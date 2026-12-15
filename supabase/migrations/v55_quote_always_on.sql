-- v55: quote requests are always on for every catalog (no seller toggle).
-- Existing catalogs are switched on, and new ones default to on.
-- submit_quote_request still checks quote_form, so keeping it true everywhere is enough.

update flipbooks set quote_form = true where quote_form is distinct from true;
alter table flipbooks alter column quote_form set default true;
