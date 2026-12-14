// Realm registry. Each realm lives in its own folder and is owned by one builder.
import GenesisRealm from './genesis/index.js';
import GalaxyRealm from './galaxy/index.js';
import BlackholeRealm from './blackhole/index.js';
import NebulaRealm from './nebula/index.js';
import SystemRealm from './system/index.js';

export const REALMS = {
  genesis: GenesisRealm,
  galaxy: GalaxyRealm,
  blackhole: BlackholeRealm,
  nebula: NebulaRealm,
  system: SystemRealm,
};
export const REALM_ORDER = ['genesis', 'galaxy', 'blackhole', 'nebula', 'system'];
