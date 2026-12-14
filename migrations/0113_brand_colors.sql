-- Club colours (change brand-colors): primary paints the navigation rail, secondary the action colour. Null = default.
alter table organization
  add column brand_primary text check (brand_primary ~ '^#[0-9a-f]{6}$'),
  add column brand_secondary text check (brand_secondary ~ '^#[0-9a-f]{6}$');
