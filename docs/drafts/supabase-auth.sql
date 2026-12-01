-- DRAFT for review. Not applied to any project. Apply after docs/supabase-schema.sql and docs/supabase-admin.sql.
--
-- What the pages do: signup.html calls Supabase Auth (/auth/v1/signup) and passes business_name, owner_name and the chosen plan as
-- user metadata. This trigger turns that into the workspace profile and an admin record.
--
-- Security note: raw_user_meta_data is supplied by the person signing up, so it must NEVER grant anything. The requested plan is
-- recorded as a note for the admin console; every new business starts on the Starter trial until an admin changes it.

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  want text := new.raw_user_meta_data ->> 'plan';
begin
  insert into profiles (id, business_name, owner_name)
  values (new.id,
          left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'business_name'), ''), 'My business'), 80),
          left(nullif(trim(new.raw_user_meta_data ->> 'owner_name'), ''), 80))
  on conflict (id) do nothing;

  insert into business_admin (profile_id, plan, status, notes)
  values (new.id, 'starter', 'Trial',
          case when want in ('host', 'fleet') then 'Requested plan: ' || want else null end)
  on conflict (profile_id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- Dashboard settings to match the pages (Authentication in the Supabase dashboard):
--   * URL configuration: set Site URL to your domain and add https://YOUR-DOMAIN/reset.html to Redirect URLs
--     (reset.html reads the recovery token from the link and lets the person choose a new password).
--   * Providers > Email: keep "Confirm email" ON, minimum password length 8, require letters and digits (matches the form).
--   * Attack protection: enable CAPTCHA (Cloudflare Turnstile or hCaptcha) and keep the default rate limits.
--   * Email templates: brand the confirmation and recovery emails; configure custom SMTP before launch.
--   * Never expose the service-role key to any page in this repository.
