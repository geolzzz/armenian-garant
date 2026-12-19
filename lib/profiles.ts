// Which acts each home-page profile starts from (step 02). Base act ids (ARLIS ids of the
// original acts) stay the same when a new consolidated edition replaces the current one.
import type { Profile } from "./client/profile-types";

export const PROFILE_ACTS: Record<Profile, number[]> = {
  lawyer: [102510, 29, 120057, 153080, 154763, 87705, 20, 51, 1527, 192589],
  accountant: [109017, 51, 137754, 137752, 169292, 487, 1457, 64546, 20, 29],
  relocant: [30348, 109017, 51, 238, 863, 169292, 1696, 309, 98338, 29],
};
