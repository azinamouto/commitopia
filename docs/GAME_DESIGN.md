# Commitopia Game Design

## World Grid

- Full island map: `16 x 16` isometric tiles (`64 x 32` px base diamond).
- Initial unlocked buildable area: `12 x 12` centered plot around the starter Town Hall.
- Territory expands via progression: `12x12` (Lv 1) -> `14x14` (Lv 3) -> `16x16` (Lv 5) with an explicit expansion action.
- Terrain types: `grass`, `water` (river winding along the eastern side), `sand` (shore accent), `stone` (plaza base).
- Bridges can only be placed on `water` tiles; standard buildings require unlocked `grass` or `stone` tiles.

## Building Categories

- **Residential**: Cottage (`1x1`), House (`1x1`), Apartment (`2x2`)
- **Technology**: Developer Workshop (`1x1`), Software Studio (`2x2`), Research Laboratory (`2x2`), Technology HQ (`2x2`)
- **Infrastructure**: Stone Road (`1x1`), Solar Power Plant (`1x1`), River Bridge (`1x1` on water)
- **Community**: Town Park (`1x1`), Library (`1x1`), Community Center (`2x2`)
- **Special**: Town Hall (`2x2`, starter monument, upgradeable, cannot be demolished)

## Citizens

Animated pixel-art citizens spawn proportionally to Population and walk smoothly along connected road, bridge, and town-plaza tiles using neighbor graph traversal.
