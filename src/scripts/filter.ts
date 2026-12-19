// 物种页筛选：活动 / 区域 / 可食程度 / 今日可捕 / 搜索，状态同步到网址参数。
import './status';

const form = document.getElementById('filters') as HTMLFormElement | null;
const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-card]'));
const count = document.getElementById('result-count');
const empty = document.getElementById('empty');

const CATCHABLE = new Set(['open', 'partial', 'noeat']);

/** 卡片今天的状态；全美页面选了某州时按该州算 */
function todayOf(c: HTMLElement, state: string): string {
  if (state && c.dataset.todayBy) {
    const hit = c.dataset.todayBy.split(' ').find((x) => x.startsWith(`${state}:`));
    return hit ? hit.slice(state.length + 1) : 'unknown';
  }
  return c.dataset.today ?? '';
}

function readForm() {
  const fd = new FormData(form!);
  return {
    q: String(fd.get('q') ?? '').trim().toLowerCase(),
    act: String(fd.get('act') ?? ''),
    region: String(fd.get('region') ?? ''),
    edib: Number(fd.get('edib') ?? 0),
    open: fd.get('open') === '1',
  };
}

/** 筛选后：更新各大类/小类的数量，隐藏没有结果的块和跳转按钮 */
function updateGroups() {
  document.querySelectorAll<HTMLElement>('[data-cat]').forEach((sec) => {
    const n = sec.querySelectorAll('[data-card]:not([hidden])').length;
    sec.hidden = n === 0;
    document.querySelectorAll<HTMLElement>(`[data-count="${sec.dataset.cat}"]`).forEach((e) => (e.textContent = String(n)));
    const jump = document.querySelector<HTMLElement>(`[data-jump="${sec.dataset.cat}"]`);
    if (jump) jump.hidden = n === 0;
  });
  document.querySelectorAll<HTMLElement>('[data-subcat]').forEach((sub) => {
    const n = sub.querySelectorAll('[data-card]:not([hidden])').length;
    sub.hidden = n === 0;
    const c = sub.querySelector<HTMLElement>('[data-subcount]');
    if (c) c.textContent = String(n);
  });
}

function apply() {
  const f = readForm();
  let shown = 0;
  for (const c of cards) {
    const ok =
      (!f.q || (c.dataset.search ?? '').includes(f.q)) &&
      (!f.act || (c.dataset.activities ?? '').split(' ').includes(f.act)) &&
      (!f.region || (c.dataset.regions ?? '').split(' ').includes(f.region)) &&
      Number(c.dataset.edibility) >= f.edib &&
      (!f.open || CATCHABLE.has(todayOf(c, f.region)));
    c.hidden = !ok;
    if (ok) shown++;
  }
  if (count) count.textContent = `显示 ${shown} / ${cards.length} 种`;
  if (empty) empty.hidden = shown !== 0;
  updateGroups();

  const params = new URLSearchParams();
  if (f.q) params.set('q', f.q);
  if (f.act) params.set('act', f.act);
  if (f.region) params.set('region', f.region);
  if (f.edib) params.set('edib', String(f.edib));
  if (f.open) params.set('open', '1');
  const qs = params.toString();
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
}

function restore() {
  const p = new URLSearchParams(location.search);
  const set = (name: string, value: string | null) => {
    if (value === null) return;
    const els = form!.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`);
    els.forEach((el) => {
      if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')) el.checked = el.value === value;
      else el.value = value;
    });
  };
  set('q', p.get('q'));
  set('act', p.get('act'));
  set('region', p.get('region'));
  set('edib', p.get('edib'));
  set('open', p.get('open'));
}

if (form) {
  restore();
  form.addEventListener('input', apply);
  form.addEventListener('change', apply);
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('reset', () => setTimeout(apply));
  apply();
}
