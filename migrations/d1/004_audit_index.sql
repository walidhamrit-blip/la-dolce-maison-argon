-- Migrations D1 — B3.1 Preview
-- Source : server/migrations/004_audit_index.sql (non modifiee).
-- Adaptations D1 : aucune. Index standards.
-- Aucune difference de dialecte SQL n a ete necessaire ; voir
-- docs/BACKOFFICE-08-B3.1-D1-PREP.md pour le rapport de compatibilite.

-- Phase 2 — index de consultation du journal d'audit (lecture seule).

CREATE INDEX idx_audit_occurred ON audit_events (occurred_at DESC, id DESC);
CREATE INDEX idx_audit_entity ON audit_events (entity_type, occurred_at DESC);
CREATE INDEX idx_audit_actor ON audit_events (actor_id, occurred_at DESC);
CREATE INDEX idx_audit_action ON audit_events (action, occurred_at DESC);
