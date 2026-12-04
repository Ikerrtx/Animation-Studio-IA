import React from 'react';

type Props = {style: 'realista' | 'estilizado' | 'mixto'; frame: number};

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

/**
 * Primera mejora mecánica:
 * - El cigüeñal gira de forma continua.
 * - La muñequilla describe una circunferencia.
 * - La biela une la muñequilla con el bulón del pistón.
 * - El pistón se desplaza siguiendo la geometría biela-manivela.
 */
export const EngineScene: React.FC<Props> = ({style, frame}) => {
  const angle = (frame / 90) * Math.PI * 2;
  const radius = 0.43;
  const rodLength = 1.42;
  const crankY = -1.48;

  const crankX = radius * Math.sin(angle);
  const crankPinY = crankY + radius * Math.cos(angle);
  const verticalDistance = Math.sqrt(
    clamp(rodLength * rodLength - crankX * crankX, 0, rodLength * rodLength),
  );
  const pistonPinY = crankPinY + verticalDistance;
  const pistonY = pistonPinY + 0.16;

  const rodMidX = crankX / 2;
  const rodMidY = (crankPinY + pistonPinY) / 2;
  const rodAngle = Math.atan2(-crankX, pistonPinY - crankPinY);
  const rodActualLength = Math.hypot(crankX, pistonPinY - crankPinY);
  const accent = style === 'estilizado' ? '#ffbf69' : '#73dfff';
  const metal = style === 'estilizado' ? '#d7dce2' : '#aebdca';

  return (
    <>
      <ambientLight intensity={1.25} />
      <directionalLight position={[4, 7, 5]} intensity={2.1} />
      <pointLight position={[-4, 2, -3]} intensity={1.15} color={accent} />

      {/* Bloque y camisa del cilindro */}
      <mesh position={[0, 0.05, 0]}>
        <boxGeometry args={[3.25, 3.35, 1.9]} />
        <meshStandardMaterial
          color="#26384b"
          metalness={0.68}
          roughness={0.3}
          transparent
          opacity={0.25}
        />
      </mesh>
      <mesh position={[0, 0.12, 0]}>
        <cylinderGeometry args={[0.73, 0.73, 2.85, 48, 1, true]} />
        <meshStandardMaterial
          color="#8fa6b8"
          metalness={0.72}
          roughness={0.24}
          transparent
          opacity={0.3}
          side={2}
        />
      </mesh>

      {/* Pistón y bulón */}
      <mesh position={[0, pistonY, 0]}>
        <cylinderGeometry args={[0.64, 0.64, 0.3, 48]} />
        <meshStandardMaterial color={metal} metalness={0.86} roughness={0.2} />
      </mesh>
      <mesh position={[0, pistonPinY, 0.02]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.11, 0.11, 1.12, 24]} />
        <meshStandardMaterial color="#71879a" metalness={0.85} roughness={0.22} />
      </mesh>

      {/* Biela: ahora conecta el bulón con la muñequilla */}
      <mesh
        position={[rodMidX, rodMidY, 0]}
        rotation={[0, 0, rodAngle]}
      >
        <boxGeometry args={[0.16, rodActualLength, 0.18]} />
        <meshStandardMaterial color="#b8c6d2" metalness={0.88} roughness={0.2} />
      </mesh>
      <mesh position={[crankX, crankPinY, 0.02]}>
        <sphereGeometry args={[0.17, 24, 24]} />
        <meshStandardMaterial color={accent} metalness={0.78} roughness={0.22} />
      </mesh>

      {/* Cigüeñal: eje central, brazo y muñequilla giratoria */}
      <mesh position={[0, crankY, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.2, 0.2, 1.45, 32]} />
        <meshStandardMaterial color="#657b8d" metalness={0.9} roughness={0.2} />
      </mesh>
      <mesh
        position={[crankX / 2, crankY + (crankPinY - crankY) / 2, 0]}
        rotation={[0, 0, -angle]}
      >
        <boxGeometry args={[0.2, radius, 0.32]} />
        <meshStandardMaterial color="#d27b42" metalness={0.8} roughness={0.23} />
      </mesh>
      <mesh position={[crankX, crankPinY, 0.05]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.15, 0.15, 1.05, 28]} />
        <meshStandardMaterial color="#e58b48" metalness={0.82} roughness={0.2} />
      </mesh>

      {/* Soportes inferiores */}
      {[-0.9, 0, 0.9].map((x, i) => (
        <mesh key={i} position={[x, -1.88, 0]}>
          <boxGeometry args={[0.25, 0.52, 0.35]} />
          <meshStandardMaterial color="#60778a" metalness={0.72} roughness={0.28} />
        </mesh>
      ))}
    </>
  );
};
