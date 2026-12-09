CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
 AND (_user_id = (select auth.uid()) OR (select auth.role()) = 'service_role');
$$;
CREATE OR REPLACE FUNCTION public.is_group_member(_user_id uuid, _group_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT EXISTS (SELECT 1 FROM public.group_members WHERE user_id = _user_id AND group_id = _group_id)
 AND (_user_id = (select auth.uid()) OR (select auth.role()) = 'service_role'
 OR EXISTS (SELECT 1 FROM public.group_members WHERE user_id = (select auth.uid()) AND group_id = _group_id));
$$;
CREATE OR REPLACE FUNCTION public.is_user_banned(_user_id uuid)
RETURNS TABLE(banned boolean, reason text, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT true, ub.reason, ub.expires_at FROM public.user_bans ub
 WHERE ub.user_id = _user_id AND ub.active AND (ub.expires_at IS NULL OR ub.expires_at > now())
 AND (_user_id = (select auth.uid()) OR (select auth.role()) = 'service_role' OR public.has_role((select auth.uid()), 'admin'))
 ORDER BY COALESCE(ub.expires_at, 'infinity'::timestamptz) DESC LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid,public.app_role), public.is_group_member(uuid,uuid), public.is_user_banned(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid,public.app_role), public.is_group_member(uuid,uuid), public.is_user_banned(uuid) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.has_premium_access()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT public.has_role((select auth.uid()), 'admin') OR EXISTS (
 SELECT 1 FROM public.user_tags ut JOIN public.tags t ON t.id=ut.tag_id
 WHERE ut.user_id=(select auth.uid()) AND t.name IN ('OWNER','ADMIN','PREMIUM'));
$$;
REVOKE EXECUTE ON FUNCTION public.has_premium_access() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.has_premium_access() TO authenticated,service_role;
ALTER POLICY "Users can create groups" ON public.group_chats TO authenticated WITH CHECK (creator_id=(select auth.uid()) AND (select public.has_premium_access()));
ALTER POLICY "Caller can create calls" ON public.call_sessions TO authenticated WITH CHECK (
 caller_id=(select auth.uid()) AND (select public.has_premium_access()) AND status='ringing'
 AND started_at IS NULL AND ended_at IS NULL AND EXISTS (SELECT 1 FROM public.connections c
 WHERE c.id=connection_id AND ((c.user1_id=caller_id AND c.user2_id=callee_id) OR (c.user2_id=caller_id AND c.user1_id=callee_id))));
CREATE OR REPLACE FUNCTION public.protect_tag_assignment() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF (NEW.tag_id IS DISTINCT FROM OLD.tag_id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.id IS DISTINCT FROM OLD.id)
 AND (select auth.role()) IS DISTINCT FROM 'service_role' AND NOT public.has_role((select auth.uid()),'admin') THEN
 RAISE EXCEPTION 'Only administrators can change tag assignments'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER protect_tag_assignment BEFORE UPDATE ON public.user_tags FOR EACH ROW EXECUTE FUNCTION public.protect_tag_assignment();
ALTER POLICY "Group creators can add members" ON public.group_members TO authenticated WITH CHECK (
 EXISTS (SELECT 1 FROM public.group_chats g WHERE g.id=group_id AND g.creator_id=(select auth.uid())));
ALTER POLICY "Users can create friend requests" ON public.friend_requests TO authenticated WITH CHECK (
 from_user_id=(select auth.uid()) AND from_user_id<>to_user_id AND status='pending');
CREATE OR REPLACE FUNCTION public.protect_friend_request() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF NEW.from_user_id IS DISTINCT FROM OLD.from_user_id OR NEW.to_user_id IS DISTINCT FROM OLD.to_user_id OR NEW.id IS DISTINCT FROM OLD.id THEN
 RAISE EXCEPTION 'Request participants cannot be changed'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND (OLD.status<>'pending' OR NEW.status NOT IN ('accepted','declined') OR (select auth.uid()) IS DISTINCT FROM OLD.to_user_id) THEN
 RAISE EXCEPTION 'Only the recipient can respond to a pending request'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER protect_friend_request BEFORE UPDATE ON public.friend_requests FOR EACH ROW EXECUTE FUNCTION public.protect_friend_request();
ALTER POLICY "Users can create connections" ON public.connections TO authenticated WITH CHECK (
 (user1_id=(select auth.uid()) OR user2_id=(select auth.uid())) AND user1_id<>user2_id AND EXISTS (
 SELECT 1 FROM public.friend_requests r WHERE r.status='accepted' AND
 ((r.from_user_id=user1_id AND r.to_user_id=user2_id) OR (r.from_user_id=user2_id AND r.to_user_id=user1_id))));
CREATE OR REPLACE FUNCTION public.connect_accepted_request() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NEW.status='accepted' AND OLD.status='pending' THEN
 PERFORM pg_advisory_xact_lock(hashtextextended(least(NEW.from_user_id,NEW.to_user_id)::text || greatest(NEW.from_user_id,NEW.to_user_id)::text,0));
 IF NOT EXISTS (SELECT 1 FROM public.connections WHERE
 (user1_id=NEW.from_user_id AND user2_id=NEW.to_user_id) OR (user1_id=NEW.to_user_id AND user2_id=NEW.from_user_id)) THEN
 INSERT INTO public.connections(user1_id,user2_id) VALUES(NEW.to_user_id,NEW.from_user_id); END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER connect_accepted_request AFTER UPDATE ON public.friend_requests FOR EACH ROW EXECUTE FUNCTION public.connect_accepted_request();
REVOKE SELECT ON public.profiles FROM anon,authenticated;
GRANT SELECT(id,username,created_at,updated_at,last_seen_at,bio,avatar_url,display_name,allow_username_search) ON public.profiles TO authenticated;
CREATE OR REPLACE FUNCTION public.my_profile() RETURNS SETOF public.profiles LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT * FROM public.profiles WHERE id=(select auth.uid()); $$;
CREATE OR REPLACE FUNCTION public.find_profile_by_code(code text) RETURNS TABLE(id uuid,username text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT p.id,p.username FROM public.profiles p WHERE p.connection_code=lower(trim(code)) AND (select auth.uid()) IS NOT NULL AND length(code) BETWEEN 1 AND 64; $$;
REVOKE EXECUTE ON FUNCTION public.my_profile(),public.find_profile_by_code(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.my_profile(),public.find_profile_by_code(text) TO authenticated,service_role;
DROP POLICY "Users can insert their own presence" ON public.user_presence;
DROP POLICY "Users can update their own presence" ON public.user_presence;
REVOKE INSERT,UPDATE ON public.user_presence FROM anon,authenticated;
ALTER POLICY "Authenticated users can upload chat media" ON storage.objects TO authenticated WITH CHECK (
 bucket_id='chat-media' AND (storage.foldername(name))[1]=(select auth.uid())::text);
ALTER POLICY "Anyone can view user tags" ON public.user_tags TO authenticated USING (true);
ALTER POLICY "Anyone can view user status" ON public.user_status TO authenticated USING (true);
REVOKE EXECUTE ON FUNCTION public.protect_tag_assignment(),public.protect_friend_request(),public.connect_accepted_request() FROM PUBLIC,anon,authenticated;