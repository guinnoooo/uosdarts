// Keeps the page still behind a full-screen list, so scrolling the list can't
// scroll the page or pull it down to refresh. Returns what lets it go again,
// back where it was.
export function holdPage() {
  const y = window.scrollY, b = document.body.style, h = document.documentElement.style;
  const was = [b.position, b.top, b.left, b.right, h.overscrollBehavior, h.scrollBehavior];
  Object.assign(b, { position: 'fixed', top: `${-y}px`, left: '0', right: '0' });
  h.overscrollBehavior = 'none';
  return () => {
    [b.position, b.top, b.left, b.right, h.overscrollBehavior] = was;
    h.scrollBehavior = 'auto';
    window.scrollTo(0, y);
    h.scrollBehavior = was[5];
  };
}
