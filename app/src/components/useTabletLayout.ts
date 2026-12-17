import { useEffect } from 'react';

// Sebagian WebView mengubah ukuran jendela saat papan ketik terbuka, sebagian hanya visualViewport.
export function useTabletLayout() {
  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    let frame = 0;
    function update() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const h = Math.min(window.innerHeight, vv?.height ?? window.innerHeight);
        root.style.setProperty('--visible-h', h + 'px');
        root.style.setProperty('--visible-y', (vv?.offsetTop ?? 0) + 'px');
        root.classList.toggle('low-screen', h < 485);
        const field = document.activeElement;
        if (!(field instanceof HTMLElement && field.matches('input,textarea,select'))) return;
        const box = field.closest('.cs-body,.modal-body');
        if (!box) return;
        const rect = field.getBoundingClientRect();
        const bounds = box.getBoundingClientRect();
        if (rect.bottom > bounds.bottom - 8) box.scrollTop += rect.bottom - bounds.bottom + 8;
        else if (rect.top < bounds.top + 8) box.scrollTop += rect.top - bounds.top - 8;
      });
    }
    update();
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      cancelAnimationFrame(frame);
      root.style.removeProperty('--visible-h');
      root.style.removeProperty('--visible-y');
      root.classList.remove('low-screen');
    };
  }, []);
}
