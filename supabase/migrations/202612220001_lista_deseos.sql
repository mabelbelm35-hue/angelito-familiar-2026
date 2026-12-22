-- Añade lista de deseos opcional por participante (máximo 600 caracteres).
alter table public.angelito_participants
  add column if not exists wishlist text not null default ''
  check (char_length(wishlist) <= 600);
