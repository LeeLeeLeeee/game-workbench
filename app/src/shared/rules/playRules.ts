import type { Delivery, EffectAttach, EffectStyle, ProceduralStyle } from '../play/types'
import rules from './playRules.json'

export const ATTACH_MODES = rules.attachModes as readonly EffectAttach[]
export const DELIVERY_KINDS = rules.deliveryKinds as readonly Delivery['kind'][]
export const EFFECT_STYLES = rules.effectStyles as readonly Exclude<EffectStyle, 'stroke'>[]
export const PROCEDURAL_STYLES = rules.proceduralStyles as readonly ProceduralStyle[]
export const PLAY_LIMITS = rules.limits
