import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import {EngineScene} from './engine-scene';

type Props = {
  title: string;
  subtitle: string;
  style: 'realista' | 'estilizado' | 'mixto';
  phaseLabels: string[];
  footerText: string;
  accentColor: string;
  backgroundColor: string;
};

export const EducationalShort: React.FC<Props> = ({
  title,
  subtitle,
  style,
  phaseLabels,
  footerText,
  accentColor,
  backgroundColor,
}) => {
  const frame = useCurrentFrame();
  const {durationInFrames} = useVideoConfig();
  const fadeIn = interpolate(frame, [0, 24], [0, 1], {extrapolateRight: 'clamp'});
  const fadeOut = interpolate(frame, [durationInFrames - 24, durationInFrames], [1, 0], {extrapolateLeft: 'clamp'});
  const opacity = Math.min(fadeIn, fadeOut);
  const labels = phaseLabels?.length === 4 ? phaseLabels : ['ADMISIÓN', 'COMPRESIÓN', 'COMBUSTIÓN', 'ESCAPE'];
  const phase = Math.min(labels.length - 1, Math.floor((frame / durationInFrames) * labels.length));
  const colors = {white: '#f4f7fb', orange: '#ff9b45'};

  return (
    <AbsoluteFill style={{background: backgroundColor, color: colors.white, fontFamily: 'Arial, sans-serif'}}>
      <AbsoluteFill style={{opacity, background: `radial-gradient(circle at 50% 38%, #173653 0%, ${backgroundColor} 68%)`}} />
      <div style={{position: 'absolute', top: 92, left: 72, right: 72, textAlign: 'center', fontSize: 54, fontWeight: 800, letterSpacing: 1, lineHeight: 1.15}}>
        {title}
      </div>
      <div style={{position: 'absolute', top: 205, left: 82, right: 82, textAlign: 'center', fontSize: 25, color: '#c0d2e4', lineHeight: 1.25}}>
        {subtitle}
      </div>
      <div style={{position: 'absolute', top: 300, left: 0, right: 0, height: 1050}}>
        <ThreeCanvas width={1080} height={1050} camera={{position: [4, 3, 7], fov: 42}}>
          <EngineScene style={style} frame={frame} />
        </ThreeCanvas>
      </div>
      <div style={{position: 'absolute', bottom: 260, left: 0, right: 0, textAlign: 'center'}}>
        <div style={{display: 'inline-block', padding: '18px 34px', borderRadius: 999, background: phase === 2 ? '#6b351b' : '#12324a', border: `2px solid ${phase === 2 ? colors.orange : accentColor}`, fontSize: 36, fontWeight: 800, letterSpacing: 3}}>
          {labels[phase]}
        </div>
        <div style={{marginTop: 28, fontSize: 27, color: '#c8d7e6'}}>{footerText}</div>
      </div>
      <div style={{position: 'absolute', bottom: 100, left: 72, right: 72, height: 8, background: '#20364b', borderRadius: 20}}>
        <div style={{height: '100%', width: `${(frame / durationInFrames) * 100}%`, background: accentColor, borderRadius: 20}} />
      </div>
    </AbsoluteFill>
  );
};
