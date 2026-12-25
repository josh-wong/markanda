import { useCallback, useState } from 'react';

// Past this share of the window, a pinned banner would leave too little room to use the page.
const MAX_PINNED_WINDOW_SHARE = 0.5;

/**
 * Says whether the banner that takes the returned ref is short enough to pin to the bottom of
 * the window, and publishes its height for the scroll padding that keeps focus out from under it.
 */
export function useConsentBannerPinning() {
  const [isPinned, setIsPinned] = useState(true);

  const bannerRef = useCallback((banner: HTMLElement) => {
    const measure = () => {
      const { height } = banner.getBoundingClientRect();
      setIsPinned(height <= window.innerHeight * MAX_PINNED_WINDOW_SHARE);
      document.documentElement.style.setProperty('--consent-banner-height', `${height}px`);
    };
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(banner);
    window.addEventListener('resize', measure);
    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', measure);
      document.documentElement.style.removeProperty('--consent-banner-height');
    };
  }, []);

  return { bannerRef, isPinned };
}
