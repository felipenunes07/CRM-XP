export const catalogSeparationMigration = String.raw`
  CREATE TABLE catalog_separation (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_key text NOT NULL UNIQUE,
    quote_number text NOT NULL,
    customer text NOT NULL,
    received_at timestamptz NOT NULL,
    requested_date text,
    items jsonb NOT NULL,
    total text NOT NULL,
    stage text NOT NULL DEFAULT 'new' CHECK (stage IN ('new','picking','done')),
    revision integer NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid
  );
  ALTER TABLE catalog_separation ENABLE ROW LEVEL SECURITY;
  CREATE INDEX catalog_separation_stage_idx ON catalog_separation(stage, received_at DESC);

  INSERT INTO permissions(key,name,description) VALUES
    ('catalog.separation.manage','Separação do catálogo','Mover pedidos entre as etapas da separação.') ON CONFLICT DO NOTHING;
  INSERT INTO role_permissions(role,permission_key) VALUES
    ('admin','catalog.separation.manage'),('operacional','catalog.separation.manage') ON CONFLICT DO NOTHING;

  CREATE FUNCTION record_catalog_separation(m whatsapp_incoming_messages) RETURNS void LANGUAGE plpgsql AS $$
  DECLARE
    body text := replace(m.message_text, chr(13), '');
    number_text text;
    amount text;
    reference text;
    urgent_date text;
    lines jsonb;
    legacy_key text;
  BEGIN
    number_text := substring(body FROM '^📋 [*]?Orçamento #([0-9]{1,12}) - Catálogo Orçamento Fácil[*]? 📋\n');
    amount := substring(body FROM '\n[*]?Total: (R\$[[:space:] ]*[0-9.]+,[0-9]{2})[*]?(\n|$)');
    IF m.from_me OR number_text IS NULL OR amount IS NULL THEN RETURN; END IF;
    SELECT jsonb_agg(jsonb_build_object('name',replace(match[1],'*',''),'quantity',match[2]::int,'unitPrice',match[3],'subtotal',match[4]) ORDER BY ord)
      INTO lines FROM regexp_matches(body,'(?:^|\n)([^\n]+)\n([1-9][0-9]{0,8})x (R\$[^\n=]+) = (R\$[^\n]+)','g') WITH ORDINALITY AS t(match,ord);
    IF lines IS NULL THEN RETURN; END IF;
    reference := substring(body FROM '\nReferência (?:do orçamento|da separação): ([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(?:\n|$)');
    urgent_date := substring(body FROM '\n⚡ [*]?Separação urgente[*]?\nEnvio solicitado para hoje, ([0-9]{2}/[0-9]{2}/[0-9]{4})\.');
    IF urgent_date IS DISTINCT FROM to_char(m.created_at AT TIME ZONE 'America/Sao_Paulo','DD/MM/YYYY') THEN
      urgent_date := NULL;
    END IF;
    legacy_key := 'legacy:' || md5(m.remote_jid || ':' || number_text || ':' || lines::text || ':' || amount);
    IF reference IS NOT NULL AND EXISTS (SELECT FROM catalog_separation WHERE source_key=legacy_key) THEN
      reference := legacy_key;
    END IF;
    INSERT INTO catalog_separation(source_key,quote_number,customer,received_at,requested_date,items,total)
      VALUES(coalesce(reference,legacy_key),number_text,
        coalesce(nullif(trim(m.chat_display_name),''),nullif(trim(m.sender_name),''),split_part(m.remote_jid,'@',1)),
        m.created_at,urgent_date,lines,amount)
    ON CONFLICT(source_key) DO UPDATE SET requested_date=excluded.requested_date
      WHERE catalog_separation.requested_date IS NULL AND excluded.requested_date IS NOT NULL;
  END $$;
  CREATE FUNCTION capture_catalog_separation() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN PERFORM record_catalog_separation(NEW); RETURN NULL; END $$;
  CREATE TRIGGER catalog_separation_incoming AFTER INSERT ON whatsapp_incoming_messages FOR EACH ROW
    WHEN (NEW.from_me IS FALSE AND NEW.message_text LIKE '📋 %')
    EXECUTE FUNCTION capture_catalog_separation();

  SELECT record_catalog_separation(m) FROM whatsapp_incoming_messages m
    WHERE NOT m.from_me AND m.message_text LIKE '📋 %'
      AND m.created_at >= (date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')
    ORDER BY m.created_at;
`;
