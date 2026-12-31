import { defineSoloGuide } from '@kampuse/games-kit/guide'
import type { Bee } from './screen'

export default defineSoloGuide<Bee[]>([
  { state: [{ x: 30, y: 35 }, { x: 70, y: 60 }], play: [{ tap: '.bee' }, { tap: '.bee' }] },
  { state: [{ x: 25, y: 70 }, { x: 60, y: 35, gold: true }], play: [{ tap: '.gold' }] },
])
