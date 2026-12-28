import desk from '../assets/window-desk.webp'
import night from '../assets/window-night.webp'
import deskMobile from '../assets/window-desk-mobile.webp'
import nightMobile from '../assets/window-night-mobile.webp'

export const homeArtwork = {
  desk: { mobile: deskMobile, wide: desk },
  night: { mobile: nightMobile, wide: night },
}
export type HomeScene = keyof typeof homeArtwork
export const homeScene = (hour: number): HomeScene => hour < 5 || hour >= 19 ? 'night' : 'desk'
const artUrl = (scene: HomeScene): string => homeArtwork[scene][window.matchMedia?.('(max-width: 767px)').matches ? 'mobile' : 'wide']

/** 拖太阳看别的时刻时，先把那张窗景取回来再换，免得换到一半是空白 */
export function loadScene(scene: HomeScene): Promise<void> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => resolve()
    img.src = artUrl(scene)
  })
}

/** Start the matching picture while the home route module is downloading. */
export function preloadHomeArtwork() {
  // 夜间配色配夜景，与 Home 里的选法一致（index.html 已经把明暗写在 <html> 上）
  const scene = document.documentElement.dataset.theme === 'dark' ? 'night' : 'desk'
  const link = document.createElement('link')
  link.rel = 'preload'
  link.as = 'image'
  link.href = artUrl(scene)
  link.setAttribute('fetchpriority', 'high')
  document.head.appendChild(link)
}
