-- =============================================================================
-- 20261203_039_reserve_deleted_usernames.sql
--
-- Erased accounts get the username `deleted_<random>` (audit B5-1). Sign-up refuses such names in the
-- app (lib/definition.js); an OAuth sign-up picks its own name here, so it is prefixed instead.
-- Same function as 20261024_001 otherwise.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.sign_in_with_provider(_id bigint, _public_id character varying, _username character varying, _email text, _image text, _provider character varying, _provider_account_id character varying, _surname character varying, _name character varying)
 RETURNS TABLE(result character varying, id character varying, username character varying, email character varying, image text, provider character varying, role character varying)
 LANGUAGE plpgsql
AS $function$
DECLARE
  _user_id bigint;
  _status public.user_status_enum;
  _verified boolean;
  _result varchar;
  _candidate varchar := _username;
  _attempt int := 0;
BEGIN
  -- `deleted_` names belong to erased accounts (accountPurgeDb.anonymizeUser): never hand one out.
  IF starts_with(lower(_username), 'deleted_') THEN
    _username := 'u_' || _username;
    _candidate := _username;
  END IF;

  -- 1. Account already linked to this provider.
  SELECT a.user_id INTO _user_id
  FROM identity.accounts a
  WHERE a.provider = _provider::provider_enum AND a.provider_account_id = _provider_account_id
  LIMIT 1;

  IF _user_id IS NOT NULL THEN
    _result := 'login';
  ELSE
    -- 2. Existing user with the same email: never linked here, the owner confirms by email.
    SELECT u.id, u.email_verified INTO _user_id, _verified FROM identity.users u WHERE lower(u.email) = _email LIMIT 1;

    IF _user_id IS NOT NULL THEN
      _result := CASE WHEN COALESCE(_verified, false) THEN 'confirm_required' ELSE 'link_required' END;
    END IF;
  END IF;

  IF _user_id IS NOT NULL THEN
    SELECT u.status INTO _status FROM identity.users u WHERE u.id = _user_id;
    IF _status <> 'active' THEN
      _result := 'blocked';
    END IF;
  END IF;

  -- 3. New user. The username gets a numeric suffix while it is taken.
  IF _user_id IS NULL THEN
    WHILE EXISTS (SELECT 1 FROM identity.users u WHERE u.username = _candidate) LOOP
      _attempt := _attempt + 1;
      IF _attempt > 5 THEN
        RAISE EXCEPTION 'Could not pick a free username for %', _username USING ERRCODE = 'P0001';
      END IF;
      _candidate := left(_username, 25) || '_' || lpad(floor(random() * 10000)::int::text, 4, '0');
    END LOOP;

    INSERT INTO identity.users (id, public_id, email, username, email_verified)
    VALUES (_id, _public_id, _email, _candidate, true);

    INSERT INTO profile.info (user_id, surname, name, image)
    VALUES (_id, _surname, _name, _image);

    INSERT INTO identity.accounts (user_id, provider, provider_account_id, provider_email)
    VALUES (_id, _provider::provider_enum, _provider_account_id, _email);

    INSERT INTO identity.user_roles (user_id, role_id)
    VALUES (_id, public.default_role_id());

    _user_id := _id;
    _result := 'created';
  END IF;

  RETURN QUERY
  SELECT
    _result,
    u.public_id AS id,
    u.username,
    u.email,
    i.image,
    _provider,
    COALESCE(r.code, 'user')::varchar AS role
  FROM identity.users u
  LEFT JOIN profile.info i ON u.id = i.user_id
  LEFT JOIN identity.user_roles ur ON u.id = ur.user_id
  LEFT JOIN identity.roles r ON r.id = ur.role_id
  WHERE u.id = _user_id
  LIMIT 1;
END;
$function$;

COMMIT;
