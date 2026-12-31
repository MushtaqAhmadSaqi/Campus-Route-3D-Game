import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import type { CampusOsmData } from '../data/osmTypes';
import { playerRigState } from '../player/playerRigState';
import { latLonToWorldMeters } from './osmProjection';
import {
  getMainGateSignTexture,
  getSandstoneConcretePBR,
  getTerracottaBrickPBR,
} from './ProceduralTextures';

interface MainGateLandmarkProps {
  data: CampusOsmData;
}

/**
 * Architectural COMSATS University Islamabad Main Gate (Gate 1) positioned
 * and oriented directly from OSM Gate 1 barrier ways.
 * Local +Z points straight INTO campus; local ±X spans across both road lanes.
 */
export function MainGateLandmark({ data }: MainGateLandmarkProps) {
  const gate = data.mainGate;
  const [gx, gz] = useMemo(
    () => latLonToWorldMeters(gate.center[0], gate.center[1]),
    [gate]
  );

  const sandstone = useMemo(() => getSandstoneConcretePBR(), []);
  const brick = useMemo(() => getTerracottaBrickPBR(), []);
  const signTex = useMemo(() => getMainGateSignTexture(), []);
  const soffitLightMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const cabinGlassMatRef = useRef<THREE.MeshStandardMaterial>(null);

  // Two clear road lanes separated by a central median pier
  const spanHalf = Math.max(10.5, Math.min(14.5, gate.width * 0.5));
  const pierPositionsX = [-spanHalf, 0, spanHalf];
  const archWidth = spanHalf * 2 + 3.2;

  useFrame(() => {
    const dusk = playerRigState.lighting.duskFactor;
    if (soffitLightMatRef.current) {
      soffitLightMatRef.current.emissiveIntensity = 0.25 + dusk * 2.1;
    }
    if (cabinGlassMatRef.current) {
      cabinGlassMatRef.current.emissiveIntensity = dusk * 0.9;
    }
  });

  useEffect(() => {
    // Textures are cached globally; no disposal needed here.
  }, []);

  return (
    <group
      name="comsats-main-gate"
      position={[gx, 0, gz]}
      rotation={[0, gate.inwardYaw, 0]}
    >
      {/* Subtle paved entrance apron & central median divider (zero z-fighting) */}
      <mesh position={[0, 0.018, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[archWidth + 3.5, 13.5]} />
        <meshStandardMaterial
          color="#5c5e63"
          transparent
          opacity={0.45}
          roughness={0.9}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-2}
        />
      </mesh>
      <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.1, 0.28, 12.2]} />
        <meshStandardMaterial color="#a8a095" roughness={0.86} />
      </mesh>

      {/* Three monumental piers (left, center island, right) */}
      {pierPositionsX.map((px, idx) => {
        const isCenter = idx === 1;
        const pw = isCenter ? 1.75 : 2.1;
        const pd = isCenter ? 2.4 : 2.9;
        return (
          <group key={px} position={[px, 0, 0]}>
            {/* Stepped granite base plinth */}
            <mesh position={[0, 0.4, 0]} castShadow receiveShadow>
              <boxGeometry args={[pw + 0.42, 0.8, pd + 0.42]} />
              <meshStandardMaterial color="#595754" roughness={0.82} />
            </mesh>
            {/* Sandstone main shaft */}
            <mesh position={[0, 2.65, 0]} castShadow receiveShadow>
              <boxGeometry args={[pw, 4.1, pd]} />
              <meshStandardMaterial
                map={sandstone.map}
                bumpMap={sandstone.bumpMap}
                bumpScale={0.03}
                roughnessMap={sandstone.roughnessMap}
                color="#e4dbd0"
                roughness={0.85}
              />
            </mesh>
            {/* Exposed terracotta-brick architectural accent band */}
            <mesh position={[0, 2.35, 0]} castShadow receiveShadow>
              <boxGeometry args={[pw + 0.08, 1.8, pd * 0.56]} />
              <meshStandardMaterial
                map={brick.map}
                bumpMap={brick.bumpMap}
                bumpScale={0.04}
                roughnessMap={brick.roughnessMap}
                color="#d8b9a6"
                roughness={0.88}
              />
            </mesh>
            {/* Pier cornice cap */}
            <mesh position={[0, 4.82, 0]} castShadow receiveShadow>
              <boxGeometry args={[pw + 0.45, 0.34, pd + 0.45]} />
              <meshStandardMaterial color="#2a323b" roughness={0.62} metalness={0.25} />
            </mesh>
          </group>
        );
      })}

      {/* Grand Overhead Entrance Arch / Fascia Beam */}
      <group position={[0, 5.65, 0]}>
        {/* Structural sandstone fascia block */}
        <mesh castShadow receiveShadow>
          <boxGeometry args={[archWidth, 1.9, 2.35]} />
          <meshStandardMaterial
            map={sandstone.map}
            bumpMap={sandstone.bumpMap}
            bumpScale={0.025}
            color="#e2d9cd"
            roughness={0.82}
          />
        </mesh>
        {/* Dark architectural top cornice & lower trim */}
        <mesh position={[0, 1.04, 0]} castShadow>
          <boxGeometry args={[archWidth + 0.7, 0.24, 2.85]} />
          <meshStandardMaterial color="#242c35" roughness={0.58} metalness={0.35} />
        </mesh>
        <mesh position={[0, -1.0, 0]} castShadow>
          <boxGeometry args={[archWidth + 0.3, 0.18, 2.6]} />
          <meshStandardMaterial color="#2d3640" roughness={0.58} metalness={0.3} />
        </mesh>

        {/* Illuminated central architectural pediment */}
        <mesh position={[0, 1.38, 0]} castShadow>
          <boxGeometry args={[12.8, 0.48, 2.65]} />
          <meshStandardMaterial
            map={brick.map}
            color="#bc866c"
            roughness={0.84}
          />
        </mesh>

        {/* Approach-side sign frieze (-Z faces arriving player!) */}
        <mesh position={[0, 0.0, -1.2]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[15.4, 1.62]} />
          <meshStandardMaterial map={signTex} roughness={0.38} metalness={0.2} />
        </mesh>
        {/* Campus-side sign frieze (+Z faces players leaving campus) */}
        <mesh position={[0, 0.0, 1.2]}>
          <planeGeometry args={[15.4, 1.62]} />
          <meshStandardMaterial map={signTex} roughness={0.38} metalness={0.2} />
        </mesh>

        {/* Warm recessed soffit ceiling lights under both lanes */}
        {[-spanHalf * 0.5, spanHalf * 0.5].map((lx) => (
          <mesh key={lx} position={[lx, -1.1, 0]}>
            <boxGeometry args={[4.2, 0.06, 0.65]} />
            <meshStandardMaterial
              ref={soffitLightMatRef}
              color="#fff4d6"
              emissive="#f7c873"
              emissiveIntensity={0.25}
              roughness={0.2}
            />
          </mesh>
        ))}
      </group>

      {/* Two Security Guard Cabins tucked outside the outer lane edges */}
      {[-1, 1].map((side) => {
        const cx = side * (spanHalf + 2.65);
        return (
          <group key={side} position={[cx, 0, -0.3]}>
            {/* Cabin body */}
            <mesh position={[0, 1.45, 0]} castShadow receiveShadow>
              <boxGeometry args={[2.9, 2.9, 3.3]} />
              <meshStandardMaterial
                map={sandstone.map}
                color="#dfd7cc"
                roughness={0.84}
              />
            </mesh>
            {/* Brick lower dado */}
            <mesh position={[0, 0.55, 0]} receiveShadow>
              <boxGeometry args={[2.96, 1.1, 3.36]} />
              <meshStandardMaterial map={brick.map} color="#c99c84" roughness={0.88} />
            </mesh>
            {/* Overhanging dark slate canopy roof */}
            <mesh position={[0, 3.02, 0]} castShadow receiveShadow>
              <boxGeometry args={[3.7, 0.24, 4.1]} />
              <meshStandardMaterial color="#252c35" roughness={0.6} metalness={0.3} />
            </mesh>
            {/* Reflective dark-tinted glass windows facing road & approach */}
            <mesh position={[0, 1.85, -1.67]}>
              <planeGeometry args={[1.95, 1.05]} />
              <meshStandardMaterial
                ref={side === -1 ? cabinGlassMatRef : undefined}
                color="#1a2c3d"
                emissive="#f7c978"
                emissiveIntensity={0}
                roughness={0.12}
                metalness={0.72}
                envMapIntensity={1.5}
              />
            </mesh>
            <mesh position={[-side * 1.47, 1.85, 0]} rotation={[0, -side * Math.PI * 0.5, 0]}>
              <planeGeometry args={[2.1, 1.05]} />
              <meshStandardMaterial
                color="#1a2c3d"
                roughness={0.12}
                metalness={0.72}
                envMapIntensity={1.5}
              />
            </mesh>
          </group>
        );
      })}

      {/* Dual open boom barriers (raised 62 deg so lanes are 100% open & passable) */}
      {[-1, 1].map((side) => (
        <group key={`boom-${side}`} position={[side * 1.05, 1.1, -0.9]}>
          <mesh position={[0, -0.35, 0]} castShadow>
            <boxGeometry args={[0.28, 1.05, 0.28]} />
            <meshStandardMaterial color="#333b44" roughness={0.55} metalness={0.6} />
          </mesh>
          <group rotation={[0, 0, side * 1.08]}>
            <mesh position={[side * 2.8, 0.12, 0]} castShadow>
              <boxGeometry args={[5.6, 0.09, 0.09]} />
              <meshStandardMaterial color="#f1f5f9" roughness={0.45} />
            </mesh>
            {[0.8, 2.2, 3.6, 4.9].map((dist) => (
              <mesh key={dist} position={[side * dist, 0.12, 0]}>
                <boxGeometry args={[0.55, 0.1, 0.1]} />
                <meshStandardMaterial color="#b91c1c" roughness={0.5} />
              </mesh>
            ))}
          </group>
        </group>
      ))}

      {/* Solid Rapier colliders on piers & guard cabins only (lanes remain wide open) */}
      <RigidBody type="fixed" colliders={false} friction={0.1}>
        {pierPositionsX.map((px, idx) => (
          <CuboidCollider
            key={`mgp-${idx}`}
            args={[idx === 1 ? 1.05 : 1.25, 2.5, idx === 1 ? 1.4 : 1.65]}
            position={[px, 2.5, 0]}
          />
        ))}
        {[-1, 1].map((side) => (
          <CuboidCollider
            key={`mgc-${side}`}
            args={[1.55, 1.6, 1.75]}
            position={[side * (spanHalf + 2.65), 1.6, -0.3]}
          />
        ))}
      </RigidBody>
    </group>
  );
}
