ALTER POLICY "Anyone can view user tags" ON public.user_tags TO authenticated USING ((select auth.uid()) IS NOT NULL);
ALTER POLICY "Anyone can view user status" ON public.user_status TO authenticated USING ((select auth.uid()) IS NOT NULL);
ALTER POLICY "Authenticated users can view announcements" ON public.announcements TO authenticated USING ((select auth.uid()) IS NOT NULL);
ALTER POLICY "Authenticated users can view profiles" ON public.profiles TO authenticated USING ((select auth.uid()) IS NOT NULL);