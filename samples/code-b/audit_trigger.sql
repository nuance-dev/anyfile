-- Remembers every change to any table it is attached to
CREATE SCHEMA IF NOT EXISTS audit;

CREATE OR REPLACE FUNCTION audit.remember() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    changed jsonb := '{}';
    k text;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        FOR k IN SELECT jsonb_object_keys(to_jsonb(NEW)) LOOP
            IF to_jsonb(NEW) -> k IS DISTINCT FROM to_jsonb(OLD) -> k THEN
                changed := changed || jsonb_build_object(k, to_jsonb(OLD) -> k);
            END IF;
        END LOOP;
        IF changed = '{}' THEN
            RETURN NEW;
        END IF;
    ELSIF TG_OP = 'DELETE' THEN
        changed := to_jsonb(OLD);
    END IF;

    PERFORM audit.write(TG_TABLE_NAME, TG_OP, changed, current_user);
    RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER remember_products
    AFTER INSERT OR UPDATE OR DELETE ON products
    FOR EACH ROW EXECUTE FUNCTION audit.remember();
