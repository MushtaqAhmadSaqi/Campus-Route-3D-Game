export interface CampusNpcSpec {
  id: string;
  name: string;
  role: string;
  avatarColor: string;
  position: [number, number, number];
  yaw: number;
  tip: string;
  routeTargetName: string;
  routeTargetPos: [number, number];
}

/**
 * 4 friendly idle campus NPCs placed near recognizable COMSATS landmarks.
 * Each offers a campus tip and a one-click A* waypoint route to a nearby destination.
 */
export const CAMPUS_NPCS: CampusNpcSpec[] = [
  {
    id: 'npc-ayesha',
    name: 'Ayesha',
    role: 'Campus Guide',
    avatarColor: '#34d399',
    position: [-24.5, 0, 108.5],
    yaw: -0.6,
    tip: 'Welcome to COMSATS Islamabad! Walk into Academic Block 1 behind me to explore real OSM indoor rooms, stairs, and elevators — or press R outdoors to summon your bike!',
    routeTargetName: 'Junaid Zaidi Library',
    routeTargetPos: [-182.3, 258.5],
  },
  {
    id: 'npc-bilal',
    name: 'Bilal',
    role: 'Library Prefect',
    avatarColor: '#fbbf24',
    position: [-180.5, 0, 256.0],
    yaw: 0.4,
    tip: 'The Junaid Zaidi Library is the quiet heart of campus. Press M anytime to open the interactive map and plot the shortest A* route between departments!',
    routeTargetName: 'Student Service Center (Cafe)',
    routeTargetPos: [-139.7, 346.4],
  },
  {
    id: 'npc-zainab',
    name: 'Zainab',
    role: 'Cafe Regular',
    avatarColor: '#fb7185',
    position: [-137.5, 0, 344.5],
    yaw: 2.3,
    tip: 'Need a chai break after lab? Press T to cycle to Golden Hour or Dusk — the campus windows and streetlamps glow warmly across the walkways!',
    routeTargetName: 'COMSATS University Mosque',
    routeTargetPos: [-51.8, -47.8],
  },
  {
    id: 'npc-usman',
    name: 'Usman',
    role: 'Physics Senior',
    avatarColor: '#a78bfa',
    position: [-68.0, 0, 121.0],
    yaw: 1.1,
    tip: 'Hit P to invite friends with a 4-letter room code, switch to Bike Grand Prix, Hide & Seek, or try the new Campus Scavenger Hunt!',
    routeTargetName: 'Academic Block 1',
    routeTargetPos: [-30.1, 101.2],
  },
];
