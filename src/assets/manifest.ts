/** Central asset keys. All textures are generated at runtime; play code must use these keys. */
export const ASSETS = {
  mouseSword: "mouse-sword",
  mouseShield: "mouse-shield",
  mouseNet: "mouse-net",
  mouseRecord: "mouse-record",
  mouseSwordDead: "mouse-sword-dead",
  mouseShieldDead: "mouse-shield-dead",
  mouseNetDead: "mouse-net-dead",
  mouseRecordDead: "mouse-record-dead",
  enemyBeetle: "enemy-beetle",
  enemyBeetleCrack: "enemy-beetle-crack",
  enemySlime: "enemy-slime",
  enemyFrog: "enemy-frog",
  enemyWagon: "enemy-wagon",
  enemyBomber: "enemy-bomber",
  enemyBomberLit: "enemy-bomber-lit",
  enemyAnt: "enemy-ant",
  enemyCrab: "enemy-crab",
  enemyTower: "enemy-tower",
  enemyQueen: "enemy-queen",
  enemyQueenCrack: "enemy-queen-crack",
  scorch: "scorch-mark",
  spore: "spore-ball",
  weakGlow: "weak-glow",
  shadow: "unit-shadow",
  spark: "spark-dot",
  puff: "puff-dot",
  trail: "trail-dot",
  poison: "poison-cloud",
  grass: "deco-grass",
  rock: "deco-rock",
  fern: "deco-fern",
  crumb: "deco-crumb",
  flower: "deco-flower",
  ground: "ground-tile",
  road: "road-tile",
  markPing: "mark-ping",
} as const;

export type AssetKey = (typeof ASSETS)[keyof typeof ASSETS];

export const MOUSE_TEXTURE: Record<string, string> = {
  sword: ASSETS.mouseSword,
  shield: ASSETS.mouseShield,
  net: ASSETS.mouseNet,
  record: ASSETS.mouseRecord,
};

export const MOUSE_DEAD_TEXTURE: Record<string, string> = {
  sword: ASSETS.mouseSwordDead,
  shield: ASSETS.mouseShieldDead,
  net: ASSETS.mouseNetDead,
  record: ASSETS.mouseRecordDead,
};

export const ENEMY_TEXTURE: Record<string, string> = {
  beetle: ASSETS.enemyBeetle,
  slime: ASSETS.enemySlime,
  frog: ASSETS.enemyFrog,
  wagon: ASSETS.enemyWagon,
  bomber: ASSETS.enemyBomber,
  ant: ASSETS.enemyAnt,
  crab: ASSETS.enemyCrab,
  tower: ASSETS.enemyTower,
  queen: ASSETS.enemyQueen,
};
