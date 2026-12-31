import { Component, Suspense, useMemo, type ReactNode } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { AVAILABLE_MODEL_FILES } from 'virtual:campus-models';
import { CUSTOM_LANDMARKS, type CustomLandmarkSpec } from '../data/customLandmarks';

class LandmarkErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

function MountedLandmark({ spec }: { spec: CustomLandmarkSpec }) {
  const gltf = useGLTF(`/models/${spec.file}`);

  const { scene, scale, groundOffsetY } = useMemo(() => {
    const cloned = gltf.scene.clone(true);
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    cloned.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cloned);
    const rawH = box.max.y - box.min.y;
    const safeH = Number.isFinite(rawH) && rawH > 0.05 ? rawH : spec.targetHeight;
    const s = spec.targetHeight / safeH;
    return { scene: cloned, scale: s, groundOffsetY: -box.min.y * s };
  }, [gltf.scene, spec.targetHeight]);

  return (
    <group
      position={[spec.position[0], groundOffsetY, spec.position[1]]}
      rotation={[0, spec.yaw ?? 0, 0]}
      scale={scale}
      name={`custom-landmark-${spec.id}`}
    >
      <primitive object={scene} />
    </group>
  );
}

export function CustomLandmarks() {
  const activeSpecs = useMemo(
    () => CUSTOM_LANDMARKS.filter((spec) => AVAILABLE_MODEL_FILES.includes(spec.file)),
    []
  );

  if (activeSpecs.length === 0) return null;

  return (
    <group name="custom-landmarks">
      {activeSpecs.map((spec) => (
        <LandmarkErrorBoundary key={spec.id}>
          <Suspense fallback={null}>
            <MountedLandmark spec={spec} />
          </Suspense>
        </LandmarkErrorBoundary>
      ))}
    </group>
  );
}
