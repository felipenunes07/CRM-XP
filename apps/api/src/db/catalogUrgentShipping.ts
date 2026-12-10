// Uma solicitação só entra na separação quando o WhatsApp da loja recebe a mensagem.
export const urgentShippingMigration = String.raw`
  CREATE TABLE catalog_urgent_shipping (
    quote_id uuid PRIMARY KEY,
    quote_number bigint NOT NULL,
    requested_for date NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    message_id text NOT NULL,
    chat_jid text NOT NULL,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','sent','review','invalid')),
    retry_after timestamptz NOT NULL DEFAULT now(),
    group_jid text,
    sent_at timestamptz
  );
  ALTER TABLE catalog_urgent_shipping ENABLE ROW LEVEL SECURITY;
  CREATE INDEX catalog_urgent_pending ON catalog_urgent_shipping (requested_for,retry_after) WHERE status='pending';

  CREATE FUNCTION capture_catalog_urgent_shipping() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE
    fields text[];
    today_sp date := (statement_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date;
  BEGIN
    fields := regexp_match(replace(NEW.message_text, chr(13), ''), '^📋 [*]?Orçamento #([1-9][0-9]{0,9}) - Catálogo Orçamento Fácil[*]? 📋\n\n⚡ [*]?Separação urgente[*]?\nEnvio solicitado para hoje, ([0-9]{2}/[0-9]{2}/[0-9]{4})\.\nReferência da separação: ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\n|$)');
    IF fields IS NOT NULL AND fields[2] = to_char(today_sp, 'DD/MM/YYYY') THEN
      INSERT INTO catalog_urgent_shipping (quote_id,quote_number,requested_for,message_id,chat_jid)
        VALUES (fields[3]::uuid,fields[1]::bigint,today_sp,NEW.message_id,NEW.remote_jid)
        ON CONFLICT (quote_id) DO NOTHING;
    END IF;
    RETURN NULL;
  END $$;
  CREATE TRIGGER catalog_urgent_incoming AFTER INSERT OR UPDATE OF message_text,from_me ON whatsapp_incoming_messages
    FOR EACH ROW WHEN (NEW.from_me IS FALSE AND NEW.message_text LIKE '📋 %' AND position('Separação urgente' in NEW.message_text) > 0)
    EXECUTE FUNCTION capture_catalog_urgent_shipping();
`;
