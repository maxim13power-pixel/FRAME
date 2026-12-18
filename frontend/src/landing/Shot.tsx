import { useState } from 'react';
import { Box, Typography } from '@mui/material';
import type { ScreenShot } from './content';

type LoadState = 'loading' | 'ready' | 'error';

interface ShotProps {
  shot: ScreenShot;
}

export default function Shot({ shot }: ShotProps) {
  const [state, setState] = useState<LoadState>('loading');

  return (
    <Box component="figure" className={`fl-shot fl-shot--${shot.variant}`}>
      <Box className={`fl-shot-media fl-shot-media--${shot.variant}`}>
        {state !== 'error' ? (
          <Box
            component="img"
            src={shot.src}
            alt={shot.alt}
            className={`fl-shot-img${state === 'ready' ? ' is-ready' : ''}`}
            loading="lazy"
            decoding="async"
            width={shot.width}
            height={shot.height}
            onLoad={() => setState('ready')}
            onError={() => setState('error')}
          />
        ) : (
          <Box className="fl-shot-placeholder">
            <Box component="span" className="fl-shot-placeholder-index" aria-hidden="true">
              {shot.index}
            </Box>
            <Box>
              <Box component="span" className="fl-shot-placeholder-label">
                Скриншот {shot.index}
              </Box>
              <Box component="p" className="fl-shot-placeholder-text">
                {shot.fallback}
              </Box>
            </Box>
          </Box>
        )}
      </Box>

      <Box component="figcaption" className="fl-shot-caption">
        <Box component="span" className="fl-shot-meta">
          {shot.meta}
        </Box>
        <Typography component="h3" className="fl-h3 fl-shot-title">
          {shot.title}
        </Typography>
        <Typography className="fl-body">{shot.text}</Typography>
        {state !== 'error' ? (
          <Box
            component="a"
            href={shot.src}
            target="_blank"
            rel="noopener noreferrer"
            className="fl-shot-open"
            aria-label={`${shot.title}: открыть скриншот в полном размере`}
          >
            Открыть скриншот в полном размере
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}
