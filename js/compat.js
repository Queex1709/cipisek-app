/* compat.js – „Režim pro starší telefon“ (hlavně starší Samsungy se zakulacenou obrazovkou a 3 tlačítky dole).
   Zapne atribut data-compat a pevné odsazení shora a zdola, protože starší systémy často hlásí bezpečné okraje jako 0. */
export function applyCompat(s) {
  const r = document.documentElement;
  if (!s?.compat) { delete r.dataset.compat; r.style.removeProperty('--cx-t'); r.style.removeProperty('--cx-b'); return; }
  r.dataset.compat = '1';
  r.style.setProperty('--cx-t', `${s.compatTop ?? 30}px`);
  r.style.setProperty('--cx-b', `${s.compatBottom ?? 48}px`);
}

/* pojistka: kdyby zůstal zamčený posun stránky po zavřeném okně, při dotyku se odemkne */
addEventListener('touchstart', () => {
  if (document.body.classList.contains('noscroll') && !document.querySelector('.sheet-back')) document.body.classList.remove('noscroll');
}, { passive: true });

/* Chrome v režimu „Verze pro počítač“ ukáže stránku jako 980 px širokou – aplikace pak vypadá zmenšená uprostřed. Upozorníme na to. */
export function checkDesktopMode() {
  try {
    const small = Math.min(screen.width, screen.height) < 700;
    const touch = navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;
    if (!(small && touch && window.innerWidth >= 900) || sessionStorage.getItem('deskWarn')) return;
    const bar = document.createElement('div');
    bar.className = 'desk-warn';
    bar.innerHTML = '<b>Aplikace je zmenšená.</b> V Chromu máš nejspíš zapnutou „Verze pro počítač“. Otevři Chrome → ⋮ → odškrtni „Verze pro počítač“ a aplikaci znovu otevři. <button type="button">Rozumím</button>';
    bar.querySelector('button').onclick = () => { bar.remove(); try { sessionStorage.setItem('deskWarn', '1'); } catch { /* nic */ } };
    document.body.append(bar);
  } catch { /* nic */ }
}
