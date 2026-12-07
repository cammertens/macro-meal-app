-- MET values from the 2024 Adult Compendium of Physical Activities
-- (Herrmann et al., J Sport Health Sci 2024; pacompendium.com), with codes.
-- Where it lists several efforts, the general or moderate row is used.
-- Not listed there, so left NULL: CrossFit-style training, resistance bands, pickleball.
update public.activity_presets p set met = v.met, compendium_code = v.code
from (values
  ('Walking (brisk)', 4.8, '17200'),
  ('Incline walking', 7.0, '17035'),            -- 6-10% grade
  ('Running', 8.0, '12150'),
  ('Treadmill walking', 3.8, '17355'),          -- 3.0-3.4 mph, flat
  ('Cycling (outdoor)', 7.0, '01014'),
  ('Stationary bike', 6.8, '01200'),
  ('Indoor cycling class', 9.0, '01270'),
  ('Swimming (laps)', 5.8, '18240'),            -- freestyle, recreational
  ('Elliptical', 5.0, '02048'),
  ('Rowing machine', 5.0, '02071'),             -- moderate
  ('Stair climbing', 9.3, '02065'),
  ('Jump rope', 11.0, '02068'),
  ('Hiking', 6.0, '17080'),
  ('Aerobic dancing', 4.8, '02005'),
  ('Step aerobics', 7.3, '02002'),              -- 6-8 inch step
  ('Cardio kickboxing', 7.3, '15457'),
  ('Boxing (heavy bag)', 5.8, '15110'),
  ('HIIT', 7.0, '02210'),                       -- moderate
  ('Weight training (general)', 3.5, '02054'),
  ('Bodyweight circuit', 6.0, '02032'),
  ('Pilates', 2.8, '02105'),
  ('Yoga (hatha)', 2.3, '02150'),
  ('Stretching', 2.3, '02101'),
  ('Basketball (game)', 8.0, '15040'),
  ('Soccer', 7.0, '15610'),                     -- casual
  ('Tennis (singles)', 8.0, '15690'),
  ('Volleyball (recreational)', 3.0, '15720'),
  ('Flag or touch football', 8.0, '15230'),
  ('Golf (walking)', 4.3, '15265'),             -- carrying clubs
  ('Yard work (mowing, raking)', 4.0, '08160'), -- raking
  ('Gardening', 3.8, '08245')
) as v(name, met, code)
where p.name = v.name;
