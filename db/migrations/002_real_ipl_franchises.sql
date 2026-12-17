-- AUCTION ARENA 3D - Migration 002: Official IPL Franchise Display Identities
-- Preserves stable primary key IDs (0..9) referenced by room_franchises and historical records.

INSERT INTO franchises (id, code, name, city, primary_color, secondary_color, emblem_key)
VALUES
  (0, 'MI', 'Mumbai Indians', 'Mumbai', '#004BA0', '#D1AB3E', 'trident'),
  (1, 'CSK', 'Chennai Super Kings', 'Chennai', '#EAB308', '#00519B', 'crown'),
  (2, 'RCB', 'Royal Challengers Bengaluru', 'Bengaluru', '#C8102E', '#D4AF37', 'lion'),
  (3, 'KKR', 'Kolkata Knight Riders', 'Kolkata', '#3A225D', '#D4AF37', 'shield'),
  (4, 'DC', 'Delhi Capitals', 'New Delhi', '#004C93', '#EF1B23', 'fort'),
  (5, 'SRH', 'Sunrisers Hyderabad', 'Hyderabad', '#F26522', '#111827', 'wing'),
  (6, 'RR', 'Rajasthan Royals', 'Jaipur', '#EA1A85', '#004BA0', 'crest'),
  (7, 'PBKS', 'Punjab Kings', 'Mullanpur', '#DD1F2D', '#E2E8F0', 'lion'),
  (8, 'LSG', 'Lucknow Super Giants', 'Lucknow', '#0057E2', '#F27D16', 'wing'),
  (9, 'GT', 'Gujarat Titans', 'Ahmedabad', '#1B2133', '#B0935A', 'spark')
ON CONFLICT (id) DO UPDATE SET
  code = EXCLUDED.code,
  name = EXCLUDED.name,
  city = EXCLUDED.city,
  primary_color = EXCLUDED.primary_color,
  secondary_color = EXCLUDED.secondary_color,
  emblem_key = EXCLUDED.emblem_key;
