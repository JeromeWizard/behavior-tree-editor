import { LoopOnce, LoopRepeat, type AnimationAction, type AnimationClip, type AnimationMixer, type Object3D } from 'three'
import type { NpcState } from '../core/brain.ts'

export { cubeCharacter, loadCharacter, type CharacterModel, type ModelLoader } from './character.ts'
export { clipsOf, guessIdle, loadCharacters, type Character, type CharacterFile } from '../characters.ts'

export interface NpcViewOptions {
  mixer?: AnimationMixer
  clips?: readonly AnimationClip[]
  fade?: number
  turnSpeed?: number
}

export class NpcView {
  private readonly actions = new Map<string, AnimationAction>()
  private current: AnimationAction | null = null
  private clipSeq = -1
  private readonly fade: number
  private readonly turnSpeed: number

  constructor(
    readonly object: Object3D,
    private readonly options: NpcViewOptions = {},
  ) {
    this.fade = options.fade ?? 0.25
    this.turnSpeed = options.turnSpeed ?? 10
  }

  update(state: NpcState, delta: number): void {
    this.object.position.set(state.x, state.y, state.z)
    const diff = Math.atan2(Math.sin(state.ry - this.object.rotation.y), Math.cos(state.ry - this.object.rotation.y))
    const step = this.turnSpeed * delta
    this.object.rotation.y += Math.abs(diff) <= step ? diff : Math.sign(diff) * step
    if (state.clipSeq !== this.clipSeq) {
      this.clipSeq = state.clipSeq
      this.playClip(state.clip, state.clipLoop)
    }
    this.options.mixer?.update(delta)
  }

  private playClip(name: string, loop: boolean): void {
    const mixer = this.options.mixer
    if (!mixer) return
    const action = this.action(mixer, name)
    if (!action) {
      console.warn(`NpcView: no clip "${name}" on ${this.object.name || 'this model'}`)
      return
    }
    action.reset()
    action.setLoop(loop ? LoopRepeat : LoopOnce, Infinity)
    action.clampWhenFinished = !loop
    action.play()
    if (this.current === action) return
    if (this.current) this.current.crossFadeTo(action, this.fade, false)
    else action.fadeIn(this.fade)
    this.current = action
  }

  private action(mixer: AnimationMixer, name: string): AnimationAction | null {
    let action = this.actions.get(name)
    if (!action) {
      const clip = this.options.clips?.find((c) => c.name === name)
      if (!clip) return null
      action = mixer.clipAction(clip)
      this.actions.set(name, action)
    }
    return action
  }
}
