import type { Skeleton } from '../../../../src/shared/maker/skeleton3d'

const archiveHero: Skeleton = {
  "body": "biped",
  "from": { "template": "small", "preset": null },
  "bones": [
    {"name": "root", "parent": null, "head": [0, 13.67, 0], "tail": [0, 18.47, 0], "connected": false, "side": "center", "group": "torso", "radius": 0, "partOf": "torso"},
    {"name": "torso", "parent": "root", "head": [0, 18.47, 0], "tail": [0, 31.87, 0], "connected": true, "side": "center", "group": "torso", "radius": 4.8, "partOf": null},
    {"name": "neck", "parent": "torso", "head": [0, 31.87, 0], "tail": [0, 32.87, 0], "connected": true, "side": "center", "group": "neck", "radius": 1.68, "partOf": "head"},
    {"name": "head", "parent": "neck", "head": [0, 32.87, 0], "tail": [0, 47.27, 0], "connected": true, "side": "center", "group": "head", "radius": 6.48, "partOf": null},
    {"name": "shoulder_far", "parent": "torso", "head": [0, 31.87, 0], "tail": [0, 31.87, -6], "connected": true, "side": "far", "group": "torso", "radius": 0, "partOf": "torso"},
    {"name": "arm_far_up", "parent": "shoulder_far", "head": [0, 31.87, -6], "tail": [0, 22.27, -6], "connected": true, "side": "far", "group": "arm", "radius": 1.44, "partOf": null},
    {"name": "arm_far_lo", "parent": "arm_far_up", "head": [0, 22.27, -6], "tail": [0, 13.63, -6], "connected": true, "side": "far", "group": "arm", "radius": 1.44, "partOf": null},
    {"name": "shoulder_near", "parent": "torso", "head": [0, 31.87, 0], "tail": [0, 31.87, 6], "connected": true, "side": "near", "group": "torso", "radius": 0, "partOf": "torso"},
    {"name": "arm_near_up", "parent": "shoulder_near", "head": [0, 31.87, 6], "tail": [0, 22.27, 6], "connected": true, "side": "near", "group": "arm", "radius": 1.44, "partOf": null},
    {"name": "arm_near_lo", "parent": "arm_near_up", "head": [0, 22.27, 6], "tail": [0, 13.63, 6], "connected": true, "side": "near", "group": "arm", "radius": 1.44, "partOf": null},
    {"name": "hip_far", "parent": "root", "head": [0, 13.67, 0], "tail": [0, 13.67, -4], "connected": false, "side": "far", "group": "torso", "radius": 0, "partOf": "torso"},
    {"name": "leg_far_up", "parent": "hip_far", "head": [0, 13.67, -4], "tail": [0, 6.47, -4], "connected": true, "side": "far", "group": "leg", "radius": 1.92, "partOf": null},
    {"name": "leg_far_lo", "parent": "leg_far_up", "head": [0, 6.47, -4], "tail": [0, 1.57, -4], "connected": true, "side": "far", "group": "leg", "radius": 1.92, "partOf": null},
    {"name": "foot_far", "parent": "leg_far_lo", "head": [0, 1.57, -4], "tail": [5.76, -0.73, -4], "connected": true, "side": "far", "group": "foot", "radius": 1.2, "partOf": null},
    {"name": "hip_near", "parent": "root", "head": [0, 13.67, 0], "tail": [0, 13.67, 4], "connected": false, "side": "near", "group": "torso", "radius": 0, "partOf": "torso"},
    {"name": "leg_near_up", "parent": "hip_near", "head": [0, 13.67, 4], "tail": [0, 6.47, 4], "connected": true, "side": "near", "group": "leg", "radius": 1.92, "partOf": null},
    {"name": "leg_near_lo", "parent": "leg_near_up", "head": [0, 6.47, 4], "tail": [0, 1.57, 4], "connected": true, "side": "near", "group": "leg", "radius": 1.92, "partOf": null},
    {"name": "foot_near", "parent": "leg_near_lo", "head": [0, 1.57, 4], "tail": [5.76, -0.73, 4], "connected": true, "side": "near", "group": "foot", "radius": 1.2, "partOf": null}
  ],
  "pose": {
      "arm_far_up": [
          0,
          0,
          -0.390731,
          0.920505
      ],
      "arm_far_lo": [
          0,
          0,
          0.087156,
          0.996195
      ],
      "arm_near_up": [
          0,
          0,
          0.390731,
          0.920505
      ],
      "arm_near_lo": [
          0,
          0,
          0.130526,
          0.991445
      ],
      "leg_far_up": [
          0,
          0,
          -0.173648,
          0.984808
      ],
      "foot_far": [
          0,
          0,
          0.173648,
          0.984808
      ],
      "leg_near_up": [
          0,
          0,
          0.173648,
          0.984808
      ],
      "foot_near": [
          0,
          0,
          -0.173648,
          0.984808
      ]
  }
}

export default archiveHero
