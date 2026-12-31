import { useEffect, useMemo } from 'react';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { PORTAL_POCKET_Y } from '../data/campusConfig';
import type { PortalTemplate } from '../stores/useGameStore';
import { ROOM_D, ROOM_H, ROOM_W } from './portalConstants';

interface PortalInteriorSceneProps {
  buildingName: string;
  template: PortalTemplate;
}

function makeFloorTexture(template: PortalTemplate): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (template === 'mosque') {
      ctx.fillStyle = '#1b5e46';
      ctx.fillRect(0, 0, size, size);
      ctx.strokeStyle = 'rgba(226, 201, 133, 0.25)';
      ctx.lineWidth = 3;
      ctx.strokeRect(8, 8, size - 16, size - 16);
      ctx.beginPath();
      ctx.moveTo(0, size * 0.5);
      ctx.lineTo(size, size * 0.5);
      ctx.stroke();
    } else if (template === 'library') {
      ctx.fillStyle = '#755336';
      ctx.fillRect(0, 0, size, size);
      for (let y = 0; y < size; y += 32) {
        ctx.fillStyle = (y / 32) % 2 === 0 ? 'rgba(255,235,200,0.06)' : 'rgba(0,0,0,0.06)';
        ctx.fillRect(0, y, size, 30);
        ctx.fillStyle = 'rgba(40,22,10,0.28)';
        ctx.fillRect(0, y + 30, size, 2);
      }
    } else if (template === 'cafe') {
      ctx.fillStyle = '#9c8a74';
      ctx.fillRect(0, 0, size, size);
      for (let y = 0; y < size; y += 64) {
        for (let x = 0; x < size; x += 64) {
          ctx.fillStyle = ((x + y) / 64) % 2 === 0 ? '#a89782' : '#8f7d68';
          ctx.fillRect(x, y, 62, 62);
        }
      }
    } else {
      const base = template === 'cs-lab' ? '#b8c3cf' : '#d2cabd';
      const alt = template === 'cs-lab' ? '#adb8c5' : '#c6beb0';
      ctx.fillStyle = '#8b8f94';
      ctx.fillRect(0, 0, size, size);
      for (let y = 0; y < size; y += 64) {
        for (let x = 0; x < size; x += 64) {
          ctx.fillStyle = ((x + y) / 64) % 2 === 0 ? base : alt;
          ctx.fillRect(x + 1, y + 1, 62, 62);
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(template === 'library' ? 5 : 6, template === 'library' ? 4 : 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

const BOOK_COLORS = ['#991b1b', '#1d4ed8', '#0f766e', '#92400e', '#4c1d95', '#334155', '#b45309'];

export function PortalInteriorScene({ template }: PortalInteriorSceneProps) {
  const halfW = ROOM_W * 0.5;
  const halfD = ROOM_D * 0.5;
  const floorTex = useMemo(() => makeFloorTexture(template), [template]);

  useEffect(() => {
    return () => {
      floorTex.dispose();
    };
  }, [floorTex]);

  return (
    <group name="portal-interior-pocket" position={[0, PORTAL_POCKET_Y, 0]}>
      {/* Balanced warm interior lighting */}
      <ambientLight intensity={0.36} color="#fff6e6" />
      <pointLight position={[-4.5, 3.6, -2]} intensity={24} distance={24} color="#fff3d6" />
      <pointLight position={[4.5, 3.6, -2]} intensity={24} distance={24} color="#fff3d6" />
      <pointLight position={[0, 3.5, 4]} intensity={16} distance={20} color="#dbeafe" />

      {/* Floor, Ceiling & Walls with Rapier Colliders */}
      <RigidBody type="fixed" colliders={false} friction={0.55}>
        <CuboidCollider args={[halfW, 0.25, halfD]} position={[0, -0.25, 0]} />
        <CuboidCollider args={[halfW, 0.25, halfD]} position={[0, ROOM_H + 0.25, 0]} />
        <CuboidCollider args={[0.25, ROOM_H * 0.5, halfD]} position={[-halfW - 0.25, ROOM_H * 0.5, 0]} />
        <CuboidCollider args={[0.25, ROOM_H * 0.5, halfD]} position={[halfW + 0.25, ROOM_H * 0.5, 0]} />
        <CuboidCollider args={[halfW, ROOM_H * 0.5, 0.25]} position={[0, ROOM_H * 0.5, -halfD - 0.25]} />
        <CuboidCollider args={[halfW, ROOM_H * 0.5, 0.25]} position={[0, ROOM_H * 0.5, halfD + 0.25]} />
      </RigidBody>

      {/* Procedural tiled/wood/carpet floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[ROOM_W, ROOM_D]} />
        <meshStandardMaterial
          map={floorTex}
          roughness={template === 'mosque' ? 0.92 : template === 'library' ? 0.62 : 0.42}
          metalness={template === 'cs-lab' ? 0.08 : 0.02}
        />
      </mesh>
      {/* Ceiling */}
      <mesh position={[0, ROOM_H, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[ROOM_W, ROOM_D]} />
        <meshStandardMaterial color="#f2efe9" roughness={0.95} />
      </mesh>
      {/* Four walls + subtle baseboard trim */}
      <mesh position={[0, ROOM_H * 0.5, -halfD]} receiveShadow>
        <boxGeometry args={[ROOM_W, ROOM_H, 0.2]} />
        <meshStandardMaterial color="#eae4da" roughness={0.88} />
      </mesh>
      <mesh position={[0, ROOM_H * 0.5, halfD]} receiveShadow>
        <boxGeometry args={[ROOM_W, ROOM_H, 0.2]} />
        <meshStandardMaterial color="#eae4da" roughness={0.88} />
      </mesh>
      <mesh position={[-halfW, ROOM_H * 0.5, 0]} receiveShadow>
        <boxGeometry args={[0.2, ROOM_H, ROOM_D]} />
        <meshStandardMaterial color="#e3ddd2" roughness={0.88} />
      </mesh>
      <mesh position={[halfW, ROOM_H * 0.5, 0]} receiveShadow>
        <boxGeometry args={[0.2, ROOM_H, ROOM_D]} />
        <meshStandardMaterial color="#e3ddd2" roughness={0.88} />
      </mesh>
      {/* Dark baseboard */}
      <mesh position={[0, 0.1, -halfD + 0.12]}>
        <boxGeometry args={[ROOM_W, 0.2, 0.05]} />
        <meshStandardMaterial color="#4b4742" roughness={0.75} />
      </mesh>

      {/* Recessed warm ceiling LED panel fixtures (emissive > 1.1 triggers soft Bloom) */}
      {[-4.5, 0, 4.5].map((lx) => (
        <group key={lx} position={[lx, ROOM_H - 0.05, -0.8]}>
          <mesh position={[0, 0.02, 0]}>
            <boxGeometry args={[0.78, 0.06, 6.2]} />
            <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.4} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.56, 0.04, 5.9]} />
            <meshStandardMaterial
              color="#fffdf5"
              emissive="#fef0c7"
              emissiveIntensity={1.55}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}

      {/* Tall sunlit frosted architectural windows with steel mullions */}
      {[-halfW + 0.13, halfW - 0.13].map((wx, sideIdx) => (
        <group key={wx} rotation={[0, sideIdx === 0 ? Math.PI / 2 : -Math.PI / 2, 0]} position={[wx, 2.25, -0.5]}>
          {[-3.4, 0, 3.4].map((wz) => (
            <group key={wz} position={[wz, 0, 0]}>
              <mesh>
                <planeGeometry args={[2.3, 2.1]} />
                <meshStandardMaterial
                  color="#fffdf7"
                  emissive="#fff2d1"
                  emissiveIntensity={1.25}
                  toneMapped={false}
                />
              </mesh>
              <mesh position={[0, 0, 0.03]}>
                <boxGeometry args={[2.42, 0.09, 0.06]} />
                <meshStandardMaterial color="#334155" metalness={0.6} roughness={0.35} />
              </mesh>
              <mesh position={[0, 0, 0.03]}>
                <boxGeometry args={[0.09, 2.2, 0.06]} />
                <meshStandardMaterial color="#334155" metalness={0.6} roughness={0.35} />
              </mesh>
              <mesh position={[0, 1.08, 0.03]}>
                <boxGeometry args={[2.46, 0.1, 0.08]} />
                <meshStandardMaterial color="#334155" metalness={0.6} roughness={0.35} />
              </mesh>
              <mesh position={[0, -1.08, 0.03]}>
                <boxGeometry args={[2.46, 0.1, 0.08]} />
                <meshStandardMaterial color="#334155" metalness={0.6} roughness={0.35} />
              </mesh>
            </group>
          ))}
        </group>
      ))}

      {/* Glowing Exit Door */}
      <group position={[0, 0, halfD - 0.25]}>
        <mesh position={[0, 1.25, 0]}>
          <boxGeometry args={[2.05, 2.5, 0.14]} />
          <meshStandardMaterial
            color="#0284c7"
            emissive="#38bdf8"
            emissiveIntensity={0.65}
            transparent
            opacity={0.78}
          />
        </mesh>
        <mesh position={[0, 0.06, -0.95]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.65, 1.0, 24]} />
          <meshStandardMaterial
            color="#38bdf8"
            emissive="#0ea5e9"
            emissiveIntensity={1.6}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Template-specific upgraded furnishings */}
      {template === 'cs-lab' && (
        <group>
          {/* Framed Whiteboard / Projector Screen + marker tray */}
          <group position={[0, 2.1, -halfD + 0.18]}>
            <mesh>
              <boxGeometry args={[6.6, 2.55, 0.06]} />
              <meshStandardMaterial color="#475569" metalness={0.5} roughness={0.4} />
            </mesh>
            <mesh position={[0, 0, 0.04]}>
              <boxGeometry args={[6.3, 2.28, 0.04]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.22} />
            </mesh>
            <mesh position={[0, -1.2, 0.12]}>
              <boxGeometry args={[4.2, 0.06, 0.14]} />
              <meshStandardMaterial color="#64748b" metalness={0.55} roughness={0.35} />
            </mesh>
          </group>
          {[-4.2, -1.0, 2.2].map((z) =>
            [-4.5, 0, 4.5].map((x) => (
              <group key={`${x}-${z}`} position={[x, 0, z]}>
                <mesh position={[0, 0.74, 0]} castShadow receiveShadow>
                  <boxGeometry args={[3.2, 0.07, 0.88]} />
                  <meshStandardMaterial color="#d4c7b4" roughness={0.62} />
                </mesh>
                {[-1.45, 1.45].map((lx) => (
                  <mesh key={lx} position={[lx, 0.37, 0]}>
                    <boxGeometry args={[0.08, 0.74, 0.76]} />
                    <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.45} />
                  </mesh>
                ))}
                {[-1.0, 0, 1.0].map((mx) => (
                  <group key={mx} position={[mx, 0, 0]}>
                    <mesh position={[0, 1.07, -0.15]}>
                      <boxGeometry args={[0.58, 0.36, 0.05]} />
                      <meshStandardMaterial color="#0f172a" emissive="#38bdf8" emissiveIntensity={0.48} />
                    </mesh>
                    <mesh position={[0, 0.84, -0.18]}>
                      <boxGeometry args={[0.1, 0.16, 0.08]} />
                      <meshStandardMaterial color="#334155" />
                    </mesh>
                    <mesh position={[0, 0.44, 0.62]}>
                      <boxGeometry args={[0.46, 0.08, 0.44]} />
                      <meshStandardMaterial color="#1e293b" />
                    </mesh>
                    <mesh position={[0, 0.68, 0.8]}>
                      <boxGeometry args={[0.44, 0.44, 0.07]} />
                      <meshStandardMaterial color="#334155" />
                    </mesh>
                  </group>
                ))}
              </group>
            ))
          )}
        </group>
      )}

      {template === 'lecture-hall' && (
        <group>
          <group position={[0, 2.05, -halfD + 0.18]}>
            <mesh>
              <boxGeometry args={[7.45, 2.4, 0.06]} />
              <meshStandardMaterial color="#7a5230" roughness={0.7} />
            </mesh>
            <mesh position={[0, 0, 0.04]}>
              <boxGeometry args={[7.15, 2.12, 0.04]} />
              <meshStandardMaterial color="#1f4e3d" roughness={0.62} />
            </mesh>
            <mesh position={[0, -1.14, 0.12]}>
              <boxGeometry args={[5.0, 0.07, 0.14]} />
              <meshStandardMaterial color="#9e7248" roughness={0.65} />
            </mesh>
          </group>
          <mesh position={[-3.3, 0.56, -halfD + 1.8]} castShadow>
            <boxGeometry args={[0.85, 1.12, 0.62]} />
            <meshStandardMaterial color="#7a5230" roughness={0.68} />
          </mesh>
          {[-3.4, -1.2, 1.0, 3.2].map((z) =>
            [-4.2, 0, 4.2].map((x) => (
              <group key={`${x}-${z}`} position={[x, 0, z]}>
                <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
                  <boxGeometry args={[2.85, 0.07, 0.64]} />
                  <meshStandardMaterial color="#9e7248" roughness={0.68} />
                </mesh>
                {[-1.25, 1.25].map((lx) => (
                  <mesh key={lx} position={[lx, 0.36, 0]}>
                    <boxGeometry args={[0.07, 0.72, 0.56]} />
                    <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.45} />
                  </mesh>
                ))}
                <mesh position={[0, 0.44, 0.5]}>
                  <boxGeometry args={[2.65, 0.08, 0.42]} />
                  <meshStandardMaterial color="#3d4957" />
                </mesh>
                <mesh position={[0, 0.68, 0.68]}>
                  <boxGeometry args={[2.65, 0.42, 0.07]} />
                  <meshStandardMaterial color="#334155" />
                </mesh>
              </group>
            ))
          )}
        </group>
      )}

      {template === 'library' && (
        <group>
          {[-5.5, -2.0, 2.0, 5.5].map((x, bi) => (
            <group key={x} position={[x, 0, -halfD + 0.8]}>
              <mesh position={[0, 1.4, 0]} castShadow receiveShadow>
                <boxGeometry args={[2.65, 2.8, 0.58]} />
                <meshStandardMaterial color="#5d3d24" roughness={0.78} />
              </mesh>
              {[0.55, 1.05, 1.55, 2.05, 2.5].map((sy, si) => (
                <group key={sy} position={[0, sy, 0.16]}>
                  {[-0.95, -0.48, 0, 0.48, 0.95].map((bx, ci) => (
                    <mesh key={bx} position={[bx, 0, 0.08]}>
                      <boxGeometry args={[0.42, 0.34, 0.28]} />
                      <meshStandardMaterial
                        color={BOOK_COLORS[(bi * 5 + si * 3 + ci) % BOOK_COLORS.length]}
                        roughness={0.85}
                      />
                    </mesh>
                  ))}
                </group>
              ))}
            </group>
          ))}
          {[-3.2, 1.4].map((z) =>
            [-3.8, 3.8].map((x) => (
              <group key={`${x}-${z}`} position={[x, 0, z]}>
                <mesh position={[0, 0.76, 0]} castShadow receiveShadow>
                  <boxGeometry args={[3.9, 0.09, 1.45]} />
                  <meshStandardMaterial color="#8f6642" roughness={0.62} />
                </mesh>
                {/* Warm brass library desk lamp */}
                <mesh position={[0, 1.0, 0]}>
                  <cylinderGeometry args={[0.12, 0.16, 0.38, 10]} />
                  <meshStandardMaterial color="#b48a34" metalness={0.72} roughness={0.3} />
                </mesh>
                <mesh position={[0, 1.2, 0]}>
                  <coneGeometry args={[0.24, 0.18, 12]} />
                  <meshStandardMaterial
                    color="#0f766e"
                    emissive="#fef0c7"
                    emissiveIntensity={1.15}
                    toneMapped={false}
                  />
                </mesh>
                {[-1.2, 0, 1.2].map((cx) => (
                  <group key={cx} position={[cx, 0, 0.95]}>
                    <mesh position={[0, 0.44, 0]}>
                      <boxGeometry args={[0.46, 0.08, 0.44]} />
                      <meshStandardMaterial color="#475569" />
                    </mesh>
                    <mesh position={[0, 0.68, 0.19]}>
                      <boxGeometry args={[0.44, 0.42, 0.07]} />
                      <meshStandardMaterial color="#334155" />
                    </mesh>
                  </group>
                ))}
              </group>
            ))
          )}
        </group>
      )}

      {template === 'cafe' && (
        <group>
          <mesh position={[0, 0.58, -halfD + 2.2]} castShadow receiveShadow>
            <boxGeometry args={[8.8, 1.16, 1.15]} />
            <meshStandardMaterial color="#6f4e37" roughness={0.62} />
          </mesh>
          <mesh position={[0, 1.18, -halfD + 2.2]}>
            <boxGeometry args={[8.9, 0.06, 1.25]} />
            <meshStandardMaterial color="#e7dfd5" roughness={0.32} />
          </mesh>
          {/* Espresso machine & menu board */}
          <mesh position={[-2.2, 1.5, -halfD + 2.2]} castShadow>
            <boxGeometry args={[0.95, 0.56, 0.6]} />
            <meshStandardMaterial color="#334155" metalness={0.78} roughness={0.25} />
          </mesh>
          <mesh position={[0, 2.55, -halfD + 0.18]}>
            <boxGeometry args={[5.4, 1.4, 0.08]} />
            <meshStandardMaterial color="#1f2937" roughness={0.6} />
          </mesh>
          {[-3.0, 0.8].map((z) =>
            [-5.0, -1.6, 1.8, 5.2].map((x) => (
              <group key={`${x}-${z}`} position={[x, 0, z]}>
                <mesh position={[0, 0.74, 0]} castShadow receiveShadow>
                  <cylinderGeometry args={[0.76, 0.76, 0.07, 16]} />
                  <meshStandardMaterial color="#e7d7c1" roughness={0.48} />
                </mesh>
                <mesh position={[0, 0.37, 0]}>
                  <cylinderGeometry args={[0.09, 0.16, 0.74, 10]} />
                  <meshStandardMaterial color="#334155" metalness={0.6} roughness={0.35} />
                </mesh>
                {[-0.95, 0.95].map((cx) => (
                  <mesh key={cx} position={[cx, 0.44, 0]}>
                    <boxGeometry args={[0.38, 0.08, 0.38]} />
                    <meshStandardMaterial color="#7c5d42" />
                  </mesh>
                ))}
              </group>
            ))
          )}
        </group>
      )}

      {template === 'mosque' && (
        <group>
          <mesh position={[0, 1.8, -halfD + 0.22]}>
            <boxGeometry args={[3.1, 3.6, 0.24]} />
            <meshStandardMaterial color="#0f766e" roughness={0.58} />
          </mesh>
          <mesh position={[0, 2.35, -halfD + 0.36]}>
            <torusGeometry args={[1.05, 0.09, 10, 28, Math.PI]} />
            <meshStandardMaterial color="#d4b15f" metalness={0.78} roughness={0.28} />
          </mesh>
          {[-4.5, -2.5, -0.5, 1.5, 3.5].map((z) => (
            <mesh key={z} position={[0, 0.02, z]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[ROOM_W - 2, 0.14]} />
              <meshStandardMaterial color="#e2c985" roughness={0.78} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}
