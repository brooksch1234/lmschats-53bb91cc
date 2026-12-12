import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { MessageCircle, Mail, Lock, User, ArrowRight, ShieldCheck } from 'lucide-react';
import { lovable } from '@/integrations/lovable';

type Mode = 'login' | 'signup' | 'verify';

export default function Auth() {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const { signIn, signUp, user } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    if (user) navigate('/chats');
  }, [user, navigate]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);

    try {
      if (mode === 'login') {
        const { error } = await signIn(email, password);
        if (error) {
          if (error.message.toLowerCase().includes('email not confirmed')) {
            toast({ title: 'Email not verified', description: 'Click the verification button in your email, then sign in.' });
            setMode('verify');
          } else {
            toast({ title: 'Login failed', description: error.message, variant: 'destructive' });
          }
        }
      } else if (mode === 'signup') {
        if (!username.trim()) {
          toast({ title: 'Username required', variant: 'destructive' });
          setLoading(false);
          return;
        }
        const { error } = await signUp(email, password, username);
        if (error) {
          if (error.message.includes('already registered')) {
            toast({ title: 'Account exists', description: 'Try logging in instead.', variant: 'destructive' });
          } else {
            toast({ title: 'Sign up failed', description: error.message, variant: 'destructive' });
          }
        } else {
          toast({ title: 'Check your email', description: 'Click the verification button in your email to confirm your account.' });
          setMode('verify');
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const resendVerification = async () => {
    setResending(true);
    const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: `${window.location.origin}/` } });
    setResending(false);
    if (error) {
      toast({ title: 'Could not resend', description: error.message, variant: 'destructive' });
    } else {
      toast({ title: 'Verification email resent', description: 'Check your inbox and spam folder for the verification button.' });
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    try {
      const { error } = await lovable.auth.signInWithOAuth('google', {
        redirect_uri: window.location.origin,
      });
      if (error) {
        toast({ title: 'Google sign-in failed', description: error.message, variant: 'destructive' });
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const title = mode === 'login' ? 'Sign in to your account' : mode === 'signup' ? 'Create your account' : 'Check your email';

  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto flex h-20 w-full max-w-6xl items-center justify-between px-5 sm:px-8">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary">
            <MessageCircle className="h-4 w-4 text-primary-foreground" />
          </div>
          <h1 className="text-base font-semibold text-foreground">LMS Chats</h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md px-5 pb-12 pt-6 sm:px-8 lg:pt-16">
        <section className="w-full" aria-labelledby="auth-title">
          <div className="mb-6">
            {mode === 'verify' && <ShieldCheck className="mb-4 h-6 w-6 text-primary" />}
            <h2 id="auth-title" className="text-2xl font-semibold text-foreground">{title}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {mode === 'login' && 'Welcome back. Enter your details below.'}
              {mode === 'signup' && 'A few details and you’re ready to chat.'}
              {mode === 'verify' && <>Open the verification email sent to <strong className="font-medium text-foreground">{email}</strong> and click its verification button.</>}
            </p>
          </div>

          {mode !== 'verify' && (
            <div className="mb-6 grid grid-cols-2 rounded-lg bg-secondary p-1" role="tablist" aria-label="Account access">
              <Button
                variant="ghost"
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => setMode('login')}
                className={`rounded-md px-3 py-2 text-sm font-medium ${mode === 'login' ? 'bg-background text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                Sign in
              </Button>
              <Button
                variant="ghost"
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => setMode('signup')}
                className={`rounded-md px-3 py-2 text-sm font-medium ${mode === 'signup' ? 'bg-background text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                Create account
              </Button>
            </div>
          )}

          {mode === 'verify' ? (
            <div className="space-y-5">
              <p className="rounded-lg border border-border p-4 text-sm leading-6 text-muted-foreground">
                After confirming your email, return here to sign in. If you don’t see the email, check your spam folder or resend it below. No code is needed.
              </p>
              <Button type="button" size="lg" className="w-full" onClick={() => setMode('login')}>
                Back to sign in
              </Button>
              <div className="flex items-center justify-between text-sm">
                <Button variant="link" type="button" onClick={resendVerification} disabled={resending} className="px-0 font-medium text-primary hover:underline disabled:opacity-50">
                  {resending ? 'Sending…' : 'Resend verification email'}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'signup' && (
                  <div className="space-y-2">
                    <Label htmlFor="username">Username</Label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="username"
                        type="text"
                        placeholder="How friends will see you"
                        value={username}
                        onChange={(event) => setUsername(event.target.value)}
                        className="h-11 bg-background pl-10"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="email"
                      type="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      className="h-11 bg-background pl-10"
                      autoComplete="email"
                      required
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="password">Password</Label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="password"
                      type="password"
                      placeholder="At least 6 characters"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="h-11 bg-background pl-10"
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      required
                      minLength={6}
                    />
                  </div>
                </div>

                <Button type="submit" size="lg" className="mt-2 w-full" disabled={loading}>
                  {loading ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
                  {!loading && <ArrowRight className="h-4 w-4" />}
                </Button>
              </form>

              <div className="my-6 flex items-center gap-3">
                <span className="h-px flex-1 bg-border" />
                <span className="text-xs text-muted-foreground">or</span>
                <span className="h-px flex-1 bg-border" />
              </div>

              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full bg-background"
                onClick={handleGoogleSignIn}
                disabled={googleLoading}
              >
                {googleLoading ? 'Connecting…' : (
                  <>
                    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                      <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                    </svg>
                    Continue with Google
                  </>
                )}
              </Button>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
