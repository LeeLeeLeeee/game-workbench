import type { WeaponScale } from '../../shared/maker/requests'
import type { DecisionsFile, ManifestFile, PoseFile, PresetFile, SkeletonFile, SpecFile, StatusFile } from '../../shared/maker/files'
import type { GameMakeFile } from '../../shared/maker/kinds'
import type { ReferenceFigure } from '../../shared/maker/stickFigure'
import type { PaletteReadResult, StyleRefOption } from '../../shared/types'

export interface CharacterRequestFiles {
  skeleton: SkeletonFile
  reference: ReferenceFigure
  scale: number
  directions: { file: string; ref: ReferenceFigure }[]
  markdown: Record<string, string>
  manifest: ManifestFile
}

export interface SkeletonChangeFiles extends CharacterRequestFiles {
  spec: Buffer
  styleImage: string | null
  sketch: Buffer | null
  decisions: DecisionsFile
}

/** Maker files under <game>/art/make/. Job status and step outputs are owned by the agent. */
export interface MakeAssetRepo {
  /** Character folders, sorted (never `_presets`). */
  listChars(): string[]
  readSpec(char: string): SpecFile | null
  writeSpec(char: string, spec: SpecFile): void
  /** sha256 of spec.json as written (manifest specSha256; the agent compares it before it starts). */
  specSha256(char: string): string
  readManifest(char: string): ManifestFile | null
  /** Write the manifest after the request text and sketch. A null sketch clears the attachment. */
  writeRequests(char: string, manifest: ManifestFile, markdown: Record<string, string>, sketch?: Buffer | null): void
  writeSkeletonChange(char: string, files: SkeletonChangeFiles): void
  readStatus(char: string): StatusFile | null
  /** Empty when missing. */
  readDecisions(char: string): DecisionsFile
  writeDecisions(char: string, file: DecisionsFile): void
  /** A read-only JSON file inside the character folder; callers narrow its shape. */
  readJson(char: string, relPath: string): unknown
  /** Files (not folders) directly in a folder of the asset, as paths relative to the asset folder, sorted; [] when missing. */
  listFiles(char: string, relDir: string): string[]
  /** A .md inside the asset folder, at most `max` characters; null when missing or outside. */
  readText(char: string, relPath: string, max: number): { text: string; truncated: boolean } | null
}

export interface MakeMediaPort {
  readWeaponScale?(name: string): WeaponScale | undefined
  /** The content-addressed drawing is published before spec.json can name it. */
  writeSketch(char: string, sha256: string, png: Buffer): void
  /** Reads the saved request attachment when no draft hash is supplied. */
  readSketch(char: string, draftHash?: string): Buffer | null
  /** skeleton.json and skeleton-ref.png, the stick figure magnified `scale` times. */
  writeSkeleton(char: string, skeleton: SkeletonFile, ref: ReferenceFigure, scale: number): void
  /** Guide pictures (prop-ref.png, tileset-ref.png): file relative to the asset folder, magnified `scale` times. */
  writeDirectionRefs(char: string, refs: { file: string; ref: ReferenceFigure }[], scale: number): void
  readMaterialTile(char: string, tileSize: number): string | null
  writeTileReferences(char: string, refs: { file: string; image: string }[], scale: number): void
  /** A PNG under the character folder as a data URL; null when missing or outside the folder. */
  readImage(char: string, relPath: string): string | null
}

export interface MakeLibraryRepo {
  /** Presets of the right shape, sorted by name; a broken skeleton is listed too (listPresets shows why). */
  listPresets(): PresetFile[]
  writePreset(preset: PresetFile): void
  /** _game.json (the game's view); null when missing. */
  readGame(): GameMakeFile | null
  writeGame(file: GameMakeFile): void
  /** 내 자세 of the right shape (_presets/poses/), sorted by file name. */
  listPoses(): PoseFile[]
  writePose(pose: PoseFile): void
  /** 기준 › 팔레트 파일, relative to the game folder. */
  readPalette(file: string): PaletteReadResult
}

export interface StyleRefPort {
  /** 그림체 참고 choices: the game's registered assets with a confirmed picture. */
  listStyleRefs(): StyleRefOption[]
  /** That registered asset's confirmed picture as a data URL; null when it has none. */
  readStyleRef(name: string): string | null
  /** style-ref.png in the asset folder: written from a data URL, removed for null. */
  writeStyleRef(char: string, image: string | null): void
}

export interface RegisteredMapMaterialReader {
  readRegisteredMapMaterial(name: string, file: string): Buffer | null
  listRegisteredMapMaterials?(): string[]
}

/** Registered props of the game (name and title), for map drafts that may use props without a maker folder. */
export interface RegisteredPropLister {
  listRegisteredProps(): { name: string; title: string }[]
}

export interface RoomDoodleFiles {
  readRoomDoodleFile(char: string, file: string): Buffer
  writeRoomDoodleFile(char: string, file: string, bytes: Buffer): void
  nextRoomDoodleRevision(char: string): number
}

export type MakeStore = RoomDoodleFiles & MakeAssetRepo & MakeMediaPort & MakeLibraryRepo & StyleRefPort & RegisteredMapMaterialReader & Partial<RegisteredPropLister>
