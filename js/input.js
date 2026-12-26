// 统一输入：虚拟摇杆（触摸/鼠标拖拽）+ 键盘 + 闪避按钮
export class InputManager {
  constructor({ zone, base, knob, dodgeBtn, canvas }) {
    this.zone = zone;
    this.base = base;
    this.knob = knob;
    this.dodgeBtn = dodgeBtn;
    this.canvas = canvas;
    this.keys = new Set();
    this.touchVec = { x: 0, y: 0 };
    this.pointerId = null;
    this.origin = { x: 0, y: 0 };
    this.dodgeQueued = false;
    this.actionHandler = null;
    this.enabled = false;
    this._bind();
  }
  onAction(fn) { this.actionHandler = fn; }
  setEnabled(v) {
    this.enabled = v;
    if (!v) this.reset();
  }
  reset() {
    this.keys.clear();
    this.touchVec = { x: 0, y: 0 };
    this.pointerId = null;
    this.base?.classList.add('hidden');
    this.dodgeQueued = false;
  }
  _bind() {
    window.addEventListener('keydown', e => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(k);
      if (k === ' ' || k === 'shift') this.dodgeQueued = true;
      if (this.actionHandler) this.actionHandler(k);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.reset());

    const start = e => {
      if (!this.enabled || this.pointerId !== null) return;
      // 避开按钮区域
      if (e.target.closest('button')) return;
      this.pointerId = e.pointerId;
      this.origin.x = e.clientX; this.origin.y = e.clientY;
      const rect = this.zone.getBoundingClientRect();
      this.base.style.left = (e.clientX - rect.left) + 'px';
      this.base.style.top = (e.clientY - rect.top) + 'px';
      this.base.classList.remove('hidden');
      this.knob.style.transform = 'translate(0px, 0px)';
      try { this.zone.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      e.preventDefault();
    };
    const move = e => {
      if (e.pointerId !== this.pointerId) return;
      const dx = e.clientX - this.origin.x, dy = e.clientY - this.origin.y;
      const max = 42;
      const d = Math.hypot(dx, dy) || 1;
      const m = Math.min(max, d);
      const nx = dx / d, ny = dy / d;
      this.touchVec = { x: (nx * m) / max, y: (ny * m) / max };
      this.knob.style.transform = `translate(${(nx * m).toFixed(1)}px, ${(ny * m).toFixed(1)}px)`;
      e.preventDefault();
    };
    const end = e => {
      if (e.pointerId !== this.pointerId) return;
      this.pointerId = null;
      this.touchVec = { x: 0, y: 0 };
      this.base.classList.add('hidden');
      this.knob.style.transform = 'translate(0px, 0px)';
    };
    this.zone.addEventListener('pointerdown', start);
    this.zone.addEventListener('pointermove', move);
    this.zone.addEventListener('pointerup', end);
    this.zone.addEventListener('pointercancel', end);
    this.dodgeBtn?.addEventListener('pointerdown', e => {
      e.stopPropagation();
      if (this.enabled) this.dodgeQueued = true;
      e.preventDefault();
    });
    // 防止双指缩放与长按菜单
    document.addEventListener('contextmenu', e => { if (this.enabled) e.preventDefault(); });
  }
  getVector() {
    let x = this.touchVec.x, y = this.touchVec.y;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) y -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y += 1;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y };
  }
  consumeDodge() {
    const v = this.dodgeQueued;
    this.dodgeQueued = false;
    return v;
  }
}
