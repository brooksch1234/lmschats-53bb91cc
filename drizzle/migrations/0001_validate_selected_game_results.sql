CREATE OR REPLACE FUNCTION public.checked_ttt_move(before_board jsonb, after_board jsonb, symbol text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE i integer; changes integer:=0; a integer; b integer; c integer; line integer[];
BEGIN
 IF before_board IS NULL OR after_board IS NULL OR jsonb_typeof(before_board)<>'array' OR jsonb_typeof(after_board)<>'array' OR jsonb_array_length(before_board)<>9 OR jsonb_array_length(after_board)<>9 THEN RAISE EXCEPTION 'Invalid board'; END IF;
 FOR i IN 0..8 LOOP
 IF COALESCE(before_board->>i,'') IS DISTINCT FROM COALESCE(after_board->>i,'') THEN
 IF COALESCE(before_board->>i,'')<>'' OR after_board->>i IS DISTINCT FROM symbol THEN RAISE EXCEPTION 'Invalid move'; END IF;
 changes:=changes+1;
 END IF;
 END LOOP;
 IF changes<>1 THEN RAISE EXCEPTION 'Play exactly one empty square'; END IF;
 FOREACH line SLICE 1 IN ARRAY ARRAY[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]] LOOP
 a:=line[1]; b:=line[2]; c:=line[3];
 IF COALESCE(after_board->>a,'')<>'' AND after_board->>a=after_board->>b AND after_board->>a=after_board->>c THEN RETURN after_board->>a; END IF;
 END LOOP;
 FOR i IN 0..8 LOOP IF COALESCE(after_board->>i,'')='' THEN RETURN NULL; END IF; END LOOP;
 RETURN 'draw';
END; $$;
CREATE OR REPLACE FUNCTION public.validate_chat_game() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE actor uuid:=(select auth.uid()); opponent uuid; result text; pick text; picks jsonb; scores jsonb; victor uuid; round_number integer;
BEGIN
 IF TG_OP='INSERT' THEN
 IF NEW.game_type NOT IN ('tictactoe','rps') THEN RAISE EXCEPTION 'Invalid game'; END IF;
 NEW.status:='pending'; NEW.winner_id:=NULL; NEW.current_turn:=NEW.player1_id;
 IF NEW.game_type='tictactoe' THEN NEW.state:=jsonb_build_object('board',jsonb_build_array('','','','','','','','',''));
 ELSE NEW.state:=jsonb_build_object('picks','{}'::jsonb,'round',1,'scores',jsonb_build_object(NEW.player1_id::text,0,NEW.player2_id::text,0)); END IF;
 RETURN NEW;
 END IF;
 IF NEW.id IS DISTINCT FROM OLD.id OR NEW.connection_id IS DISTINCT FROM OLD.connection_id OR NEW.player1_id IS DISTINCT FROM OLD.player1_id OR NEW.player2_id IS DISTINCT FROM OLD.player2_id OR NEW.game_type IS DISTINCT FROM OLD.game_type THEN RAISE EXCEPTION 'Game participants cannot be changed'; END IF;
 IF actor IS NULL OR actor NOT IN (OLD.player1_id,OLD.player2_id) THEN RAISE EXCEPTION 'Players only'; END IF;
 IF OLD.status='pending' THEN
 IF actor<>OLD.player2_id OR NEW.status<>'active' OR NEW.state IS DISTINCT FROM OLD.state THEN RAISE EXCEPTION 'Only the invited player can accept'; END IF;
 NEW.winner_id:=NULL; NEW.current_turn:=OLD.current_turn; RETURN NEW;
 END IF;
 IF OLD.status<>'active' THEN RAISE EXCEPTION 'Game already finished'; END IF;
 opponent:=CASE WHEN actor=OLD.player1_id THEN OLD.player2_id ELSE OLD.player1_id END;
 IF OLD.game_type='tictactoe' THEN
 IF OLD.current_turn IS DISTINCT FROM actor THEN RAISE EXCEPTION 'Not your turn'; END IF;
 result:=public.checked_ttt_move(OLD.state->'board',NEW.state->'board',CASE WHEN actor=OLD.player1_id THEN 'X' ELSE 'O' END);
 NEW.state:=jsonb_build_object('board',NEW.state->'board');
 NEW.status:=CASE WHEN result IS NULL THEN 'active' ELSE 'finished' END;
 NEW.winner_id:=CASE WHEN result='X' THEN OLD.player1_id WHEN result='O' THEN OLD.player2_id ELSE NULL END;
 NEW.current_turn:=CASE WHEN result IS NULL THEN opponent ELSE NULL END;
 ELSE
 picks:=COALESCE(OLD.state->'picks','{}'::jsonb); scores:=OLD.state->'scores'; round_number:=COALESCE((OLD.state->>'round')::integer,1);
 IF picks ? OLD.player1_id::text AND picks ? OLD.player2_id::text THEN
 IF NEW.state->'picks' IS DISTINCT FROM '{}'::jsonb OR (NEW.state->>'round')::integer IS DISTINCT FROM round_number+1 THEN RAISE EXCEPTION 'Start the next round'; END IF;
 NEW.state:=jsonb_build_object('picks','{}'::jsonb,'round',round_number+1,'scores',scores,'lastRound',OLD.state->'lastRound');
 NEW.status:=OLD.status; NEW.winner_id:=OLD.winner_id; NEW.current_turn:=OLD.current_turn; RETURN NEW;
 END IF;
 IF picks ? actor::text THEN RAISE EXCEPTION 'Choice already submitted'; END IF;
 pick:=NEW.state->'picks'->>actor::text;
 IF pick IS NULL OR pick NOT IN ('rock','paper','scissors') THEN RAISE EXCEPTION 'Choose rock, paper or scissors'; END IF;
 IF NEW.state->'picks'->opponent::text IS DISTINCT FROM picks->opponent::text THEN RAISE EXCEPTION 'Cannot choose for another player'; END IF;
 picks:=picks || jsonb_build_object(actor::text,pick);
 IF picks ? opponent::text THEN
 IF pick<>picks->>opponent::text THEN
 victor:=CASE WHEN (pick='rock' AND picks->>opponent::text='scissors') OR (pick='paper' AND picks->>opponent::text='rock') OR (pick='scissors' AND picks->>opponent::text='paper') THEN actor ELSE opponent END;
 scores:=jsonb_set(scores,ARRAY[victor::text],to_jsonb(COALESCE((scores->>victor::text)::integer,0)+1));
 END IF;
 NEW.state:=jsonb_build_object('picks',picks,'round',round_number,'scores',scores,'lastRound',picks);
 ELSE NEW.state:=jsonb_build_object('picks',picks,'round',round_number,'scores',scores,'lastRound',OLD.state->'lastRound'); END IF;
 NEW.winner_id:=CASE WHEN (scores->>OLD.player1_id::text)::integer>=3 THEN OLD.player1_id WHEN (scores->>OLD.player2_id::text)::integer>=3 THEN OLD.player2_id ELSE NULL END;
 NEW.status:=CASE WHEN NEW.winner_id IS NULL THEN 'active' ELSE 'finished' END;
 NEW.current_turn:=OLD.current_turn;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER validate_chat_game BEFORE INSERT OR UPDATE ON public.chat_games FOR EACH ROW EXECUTE FUNCTION public.validate_chat_game();
CREATE OR REPLACE FUNCTION public.validate_legacy_ttt() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE actor uuid:=(select auth.uid()); symbol text; result text;
BEGIN
 IF TG_OP='INSERT' THEN
 NEW.board:='[null,null,null,null,null,null,null,null,null]'::jsonb; NEW.winner:=NULL; NEW.status:='waiting'; NEW.current_turn:='X'; NEW.player_o_id:=NULL; RETURN NEW;
 END IF;
 IF NEW.id IS DISTINCT FROM OLD.id OR NEW.player_x_id IS DISTINCT FROM OLD.player_x_id THEN RAISE EXCEPTION 'Game creator cannot change'; END IF;
 IF OLD.status='waiting' THEN
 IF actor IS NULL OR actor=OLD.player_x_id OR NEW.player_o_id IS DISTINCT FROM actor OR NEW.status<>'playing' OR NEW.board IS DISTINCT FROM OLD.board THEN RAISE EXCEPTION 'Join a waiting game'; END IF;
 NEW.current_turn:='X'; NEW.winner:=NULL; RETURN NEW;
 END IF;
 IF NEW.player_o_id IS DISTINCT FROM OLD.player_o_id OR OLD.status<>'playing' THEN RAISE EXCEPTION 'Game cannot be changed'; END IF;
 symbol:=CASE WHEN actor=OLD.player_x_id THEN 'X' WHEN actor=OLD.player_o_id THEN 'O' ELSE NULL END;
 IF symbol IS NULL OR OLD.current_turn<>symbol THEN RAISE EXCEPTION 'Not your turn'; END IF;
 result:=public.checked_ttt_move(OLD.board,NEW.board,symbol);
 NEW.winner:=CASE WHEN result='draw' THEN NULL ELSE result END;
 NEW.status:=CASE WHEN result IS NULL THEN 'playing' ELSE 'finished' END;
 NEW.current_turn:=CASE WHEN symbol='X' THEN 'O' ELSE 'X' END;
 RETURN NEW;
END; $$;
CREATE TRIGGER validate_legacy_ttt BEFORE INSERT OR UPDATE ON public.tictactoe_games FOR EACH ROW EXECUTE FUNCTION public.validate_legacy_ttt();
ALTER POLICY "Players can update their games" ON public.tictactoe_games TO authenticated USING ((select auth.uid()) IN (player_x_id,player_o_id) OR status='waiting') WITH CHECK ((select auth.uid()) IN (player_x_id,player_o_id));
REVOKE EXECUTE ON FUNCTION public.checked_ttt_move(jsonb,jsonb,text),public.validate_chat_game(),public.validate_legacy_ttt() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.checked_ttt_move(jsonb,jsonb,text) TO authenticated,service_role;