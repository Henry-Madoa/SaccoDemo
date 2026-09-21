-- County and sub-county codes. Counties carry Kenya's official three-digit county codes
-- (001 Mombasa … 019 Nyeri … 047 Nairobi); a sub-county is coded under its county as
-- <county code>-<nn>, numbered in the order the sub-counties were listed (the administrative
-- order, which follows the constituencies). Both are editable on the Setup Pool → Counties card.

ALTER TABLE "county" ADD COLUMN IF NOT EXISTS "code" TEXT;
ALTER TABLE "sub_county" ADD COLUMN IF NOT EXISTS "code" TEXT;

UPDATE "county" c SET "code" = v.code
FROM (VALUES
  ('001','Mombasa'), ('002','Kwale'), ('003','Kilifi'), ('004','Tana River'), ('005','Lamu'), ('006','Taita-Taveta'),
  ('007','Garissa'), ('008','Wajir'), ('009','Mandera'), ('010','Marsabit'), ('011','Isiolo'), ('012','Meru'),
  ('013','Tharaka-Nithi'), ('014','Embu'), ('015','Kitui'), ('016','Machakos'), ('017','Makueni'), ('018','Nyandarua'),
  ('019','Nyeri'), ('020','Kirinyaga'), ('021','Murang''a'), ('022','Kiambu'), ('023','Turkana'), ('024','West Pokot'),
  ('025','Samburu'), ('026','Trans Nzoia'), ('027','Uasin Gishu'), ('028','Elgeyo-Marakwet'), ('029','Nandi'),
  ('030','Baringo'), ('031','Laikipia'), ('032','Nakuru'), ('033','Narok'), ('034','Kajiado'), ('035','Kericho'),
  ('036','Bomet'), ('037','Kakamega'), ('038','Vihiga'), ('039','Bungoma'), ('040','Busia'), ('041','Siaya'), ('042','Kisumu'),
  ('043','Homa Bay'), ('044','Migori'), ('045','Kisii'), ('046','Nyamira'), ('047','Nairobi')
) AS v(code, name)
WHERE lower(c."name") = lower(v.name) AND c."code" IS NULL;

-- Any county added by hand that is not one of the 47 gets the next free number.
UPDATE "county" c SET "code" = LPAD((47 + r.rn)::text, 3, '0')
FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY id) AS rn FROM "county" WHERE "code" IS NULL) r
WHERE c.id = r.id;

UPDATE "sub_county" s SET "code" = c."code" || '-' || LPAD(r.rn::text, 2, '0')
FROM "county" c,
     (SELECT id, ROW_NUMBER() OVER (PARTITION BY county_id ORDER BY id) AS rn FROM "sub_county") r
WHERE s.id = r.id AND c.id = s.county_id AND s."code" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "ux_county_code" ON "county"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "ux_sub_county_code" ON "sub_county"("code");
