import React from 'react';
import {Composition} from 'remotion';
import {EducationalShort} from './video';

export const Root: React.FC = () => (
  <Composition
    id="AnimaEducativo"
    component={EducationalShort}
    durationInFrames={450}
    fps={30}
    width={1080}
    height={1920}
    defaultProps={{
      title: '¿Cómo funciona un motor de automóvil?',
      subtitle: 'Del movimiento del pistón a la rotación del cigüeñal',
      style: 'mixto' as const,
      phaseLabels: ['ADMISIÓN', 'COMPRESIÓN', 'COMBUSTIÓN', 'ESCAPE'],
      footerText: 'Animación educativa · ANIMA STUDIO AI',
      accentColor: '#65d9ff',
      backgroundColor: '#07111f',
    }}
  />
);
