import desk from '../assets/window-desk.webp'
import night from '../assets/window-night.webp'
import deskMobile from '../assets/window-desk-mobile.webp'
import nightMobile from '../assets/window-night-mobile.webp'

export const homeArtwork = {
  desk: { mobile: deskMobile, wide: desk },
  night: { mobile: nightMobile, wide: night },
}
export const homeScene = (hour: number) => hour < 5 || hour >= 19 ? 'night' : 'desk'

/** Start the matching picture while the home route module is downloading. */
export function preloadHomeArtwork() {
  const art = homeArtwork[homeScene(new Date().getHours())]
  const link = document.createElement('link')
  link.rel = 'preload'
  link.as = 'image'
  link.href = window.matchMedia?.('(max-width: 767px)').matches ? art.mobile : art.wide
  link.setAttribute('fetchpriority', 'high')
  document.head.appendChild(link)
}
