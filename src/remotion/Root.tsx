import React from 'react';
import { Composition } from 'remotion';
import {
  EducationalVideoComposition,
  type EducationalCompositionProps,
} from './EducationalVideoComposition';
import { DEFAULT_TRACKS, type Project } from '../types/project';
import { getProjectDuration, secondsToFrames } from '../engine/timelineMath';

const FALLBACK_PROJECT: Project = {
  id: 'cli_default',
  schemaVersion: 1,
  name: 'ChalkCut Render',
  description: '',
  createdAt: 0,
  updatedAt: 0,
  settings: {
    width: 1920,
    height: 1080,
    fps: 30,
    aspectRatio: '16:9',
    backgroundColor: '#FAF6EB',
    defaultExportResolution: '1080p',
    defaultLanguage: 'en',
  },
  scenes: [],
  tracks: DEFAULT_TRACKS,
  clips: [],
  assetIds: [],
};

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="chalkcut-educational-video"
      component={EducationalVideoComposition}
      durationInFrames={300}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{
        project: FALLBACK_PROJECT,
        assetUrlMap: {},
      }}
      calculateMetadata={({ props }: { props: EducationalCompositionProps }) => {
        const p = props.project ?? FALLBACK_PROJECT;
        const fps = p.settings.fps || 30;
        const durSec = getProjectDuration(p);
        return {
          fps,
          width: p.settings.width || 1920,
          height: p.settings.height || 1080,
          durationInFrames: Math.max(1, secondsToFrames(durSec, fps)),
        };
      }}
    />
  );
};
