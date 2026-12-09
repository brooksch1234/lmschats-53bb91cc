DROP POLICY "Users can create connections" ON public.connections;
REVOKE INSERT ON public.connections FROM anon,authenticated;
GRANT INSERT ON public.connections TO service_role;