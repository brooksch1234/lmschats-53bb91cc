import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import {
  MessageCircle, UserPlus, Copy, Check, ArrowRight, Users, Palette, Gamepad2,
} from 'lucide-react';
import { OnlineIndicator } from '@/components/OnlineIndicator';

interface RecentChat {
  id: string;
  username: string;
  user_id: string;
  last_message: string;
}

interface RecentGroup {
  id: string;
  name: string;
  member_count: number;
}

export default function ChatWelcome() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { toast } = useToast();
  const [code, setCode] = useState('');
  const [username, setUsername] = useState('');
  const [copied, setCopied] = useState(false);
  const [recents, setRecents] = useState<RecentChat[]>([]);
  const [groups, setGroups] = useState<RecentGroup[]>([]);
  const [friendCount, setFriendCount] = useState(0);
  const [pendingRequests, setPendingRequests] = useState(0);

  useEffect(() => {
    if (!user) return;

    (async () => {
      const { data: profile } = await supabase
        .from('profiles')
        .select('username, connection_code')
        .eq('id', user.id)
        .maybeSingle();

      if (profile) {
        setCode(profile.connection_code || '');
        setUsername(profile.username || '');
      }

      const { data: conns } = await supabase
        .from('connections')
        .select('*')
        .or(`user1_id.eq.${user.id},user2_id.eq.${user.id}`)
        .limit(8);

      const enriched = await Promise.all(
        (conns || []).map(async (connection: any) => {
          const otherId = connection.user1_id === user.id ? connection.user2_id : connection.user1_id;
          const { data: otherProfile } = await supabase
            .from('profiles')
            .select('id, username')
            .eq('id', otherId)
            .maybeSingle();
          const { data: last } = await supabase
            .from('messages')
            .select('content, message_type')
            .eq('connection_id', connection.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          let lastMessage = 'Start the conversation';
          if (last?.message_type === 'image') lastMessage = 'Sent an image';
          else if (last?.message_type === 'voice') lastMessage = 'Sent a voice message';
          else if (last?.message_type === 'game') lastMessage = 'Sent a game invite';
          else if (last?.content) lastMessage = last.content;

          return {
            id: connection.id,
            username: otherProfile?.username || 'Unknown',
            user_id: otherId,
            last_message: lastMessage,
          };
        })
      );

      setRecents(enriched.slice(0, 4));
      setFriendCount(enriched.length);

      const { data: memberships } = await supabase
        .from('group_members')
        .select('group_id')
        .eq('user_id', user.id);

      if (memberships?.length) {
        const ids = memberships.map((membership: any) => membership.group_id);
        const { data: userGroups } = await supabase
          .from('group_chats')
          .select('*')
          .in('id', ids)
          .limit(3);

        const groupsWithCounts = await Promise.all(
          (userGroups || []).map(async (group: any) => {
            const { count } = await supabase
              .from('group_members')
              .select('*', { count: 'exact', head: true })
              .eq('group_id', group.id);

            return { id: group.id, name: group.name, member_count: count || 0 };
          })
        );
        setGroups(groupsWithCounts);
      } else {
        setGroups([]);
      }

      const { count } = await supabase
        .from('friend_requests')
        .select('*', { count: 'exact', head: true })
        .eq('to_user_id', user.id)
        .eq('status', 'pending');
      setPendingRequests(count || 0);
    })();
  }, [user]);

  const copyCode = () => {
    if (!code) return;
    navigator.clipboard.writeText(code);
    setCopied(true);
    toast({ title: 'Code copied', description: 'Share it with a friend.' });
    setTimeout(() => setCopied(false), 1800);
  };

  const openToolbarControl = (selector: string) => {
    document.querySelector<HTMLButtonElement>(selector)?.click();
  };

  return (
    <div className="flex-1 overflow-y-auto bg-background">
      <div className="mx-auto w-full max-w-6xl px-5 py-7 sm:px-8 sm:py-10">
        <header className="flex flex-col gap-5 border-b border-border pb-7 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="mb-1 text-sm text-muted-foreground">Home</p>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Welcome back{username ? `, ${username}` : ''}.
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">Pick up a conversation or start something new.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => openToolbarControl('[data-add-friend-trigger]')}>
              <UserPlus className="h-4 w-4" />
              Add friend
              {pendingRequests > 0 && (
                <span className="rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">
                  {pendingRequests}
                </span>
              )}
            </Button>
            <Button onClick={() => openToolbarControl('[data-create-group-trigger]')}>
              <Users className="h-4 w-4" />
              New group
            </Button>
          </div>
        </header>

        <div className="grid gap-10 py-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-14">
          <section aria-labelledby="recent-chats-heading">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 id="recent-chats-heading" className="text-base font-semibold text-foreground">Recent chats</h2>
              <span className="text-xs text-muted-foreground">{friendCount} {friendCount === 1 ? 'connection' : 'connections'}</span>
            </div>

            {recents.length === 0 ? (
              <div className="border-y border-border py-12 text-center">
                <MessageCircle className="mx-auto mb-3 h-6 w-6 text-muted-foreground" />
                <p className="font-medium text-foreground">No conversations yet</p>
                <p className="mt-1 text-sm text-muted-foreground">Add a friend to send your first message.</p>
                <Button variant="link" className="mt-3" onClick={() => openToolbarControl('[data-add-friend-trigger]')}>
                  Add your first friend <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <div className="border-y border-border">
                {recents.map((chat) => (
                  <button
                    key={chat.id}
                    onClick={() => navigate(`/chat/${chat.id}`)}
                    className="group flex w-full items-center gap-3 border-b border-border px-2 py-4 text-left last:border-b-0 hover:bg-secondary/45"
                  >
                    <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-secondary">
                      <span className="text-sm font-semibold text-foreground">{chat.username.charAt(0).toUpperCase()}</span>
                      <div className="absolute -bottom-0.5 -right-0.5">
                        <OnlineIndicator userId={chat.user_id} />
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{chat.username}</p>
                      <p className="mt-1 truncate text-sm text-muted-foreground">{chat.last_message}</p>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                  </button>
                ))}
              </div>
            )}
          </section>

          <aside className="space-y-8">
            <section className="rounded-xl border border-border bg-card p-4" aria-labelledby="connection-code-heading">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 id="connection-code-heading" className="text-sm font-semibold text-foreground">Your connection code</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Friends can use this to find you.</p>
                </div>
                <Button variant="ghost" size="icon" onClick={copyCode} aria-label="Copy connection code">
                  {copied ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
              <button
                onClick={copyCode}
                className="mt-4 w-full rounded-lg bg-secondary px-3 py-3 text-left font-mono text-lg font-bold tracking-[0.18em] text-foreground"
              >
                {code ? code.toUpperCase() : '••••••••'}
              </button>
            </section>

            <section aria-labelledby="groups-heading">
              <div className="mb-3 flex items-center justify-between">
                <h2 id="groups-heading" className="text-base font-semibold text-foreground">Groups</h2>
                <span className="text-xs text-muted-foreground">{groups.length}</span>
              </div>
              {groups.length === 0 ? (
                <p className="border-y border-border py-5 text-sm text-muted-foreground">You haven’t joined any groups yet.</p>
              ) : (
                <div className="border-y border-border">
                  {groups.map((group) => (
                    <button
                      key={group.id}
                      onClick={() => navigate(`/group/${group.id}`)}
                      className="flex w-full items-center gap-3 border-b border-border px-1 py-3 text-left last:border-b-0 hover:bg-secondary/45"
                    >
                      <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{group.name}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{group.member_count} members</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section aria-labelledby="more-heading">
              <h2 id="more-heading" className="mb-3 text-base font-semibold text-foreground">More to explore</h2>
              <div className="border-y border-border">
                <button
                  onClick={() => openToolbarControl('[data-theme-trigger]')}
                  className="flex w-full items-center gap-3 border-b border-border px-1 py-3 text-left hover:bg-secondary/45"
                >
                  <Palette className="h-4 w-4 text-muted-foreground" />
                  <div className="flex-1">
                    <p className="text-sm font-medium text-foreground">Change your theme</p>
                    <p className="text-xs text-muted-foreground">Choose colors and motion.</p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-muted-foreground" />
                </button>
                <button
                  onClick={() => toast({ title: 'Mini-games', description: 'Open any chat and select the gamepad icon to challenge a friend.' })}
                  className="flex w-full items-center gap-3 px-1 py-3 text-left hover:bg-secondary/45"
                >
                  <Gamepad2 className="h-4 w-4 text-muted-foreground" />
                  <div className="flex-1">
                    <p className="text-sm font-medium text-foreground">Play a mini-game</p>
                    <p className="text-xs text-muted-foreground">Send a challenge from a chat.</p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-muted-foreground" />
                </button>
              </div>
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
