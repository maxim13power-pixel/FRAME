import { Box, Button, Typography } from '@mui/material';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import { Link as RouterLink } from 'react-router-dom';
import {
  CTA_LABEL,
  HERO,
  HERO_ROWS,
  HERO_SUMMARY,
  REGISTER_URL,
  formatFact,
  formatMoney,
  formatPlan,
  formatQuantity,
  rowPercent,
} from './content';

const factPercent = Math.round((HERO_SUMMARY.fact / HERO_SUMMARY.plan) * 100);

export default function HeroSection() {
  return (
    <Box component="section" className="fl-hero" aria-labelledby="fl-hero-title">
      <Box className="fl-container fl-hero-inner">
        <Box className="fl-hero-grid">
          <Box className="fl-hero-copy">
            <Typography className="fl-eyebrow">{HERO.eyebrow}</Typography>
            <Typography component="h1" id="fl-hero-title" className="fl-h1">
              План и факт —{' '}
              <br className="fl-hero-br" />
              <Box component="span" className="fl-h1-accent">
                по одной смете,
              </Box>{' '}
              <br className="fl-hero-br" />
              а не по чатам.
            </Typography>

            <Typography className="fl-lead">
              Фиксируйте объёмы с телефона, прикладывайте фото и видьте, где смета разошлась с
              объектом. План и факт по деньгам и объёмам — без сводных таблиц.
            </Typography>

            <Box component="ul" className="fl-checks" aria-label="Что важно">
              {HERO.bullets.map((bullet) => (
                <Box component="li" key={bullet}>
                  <CheckRoundedIcon className="fl-check-icon" aria-hidden="true" />
                  <span>{bullet}</span>
                </Box>
              ))}
            </Box>

            <Box className="fl-hero-actions">
              <Button
                component={RouterLink}
                to={REGISTER_URL}
                variant="contained"
                disableElevation
                className="fl-btn fl-btn-lg"
                endIcon={<ArrowForwardRoundedIcon />}
              >
                {CTA_LABEL}
              </Button>
              <Button
                component="a"
                href="#how"
                variant="outlined"
                className="fl-btn fl-btn-lg fl-btn-ghost"
              >
                Посмотреть, как работает
              </Button>
            </Box>

            <Typography className="fl-hint">
              <Box component="strong">{HERO.hintStrong}</Box> {HERO.hint}
            </Typography>
          </Box>

          <Box className="fl-hero-visual">
            <Box component="article" className="fl-sheet">
              <Box className="fl-sheet-head">
                <Box>
                  <Box component="div" className="fl-sheet-kicker">
                    {HERO.visual.kicker}
                  </Box>
                  <Box component="div" className="fl-sheet-title">
                    {HERO.visual.title}
                  </Box>
                </Box>
                <Box component="span" className="fl-sheet-tag">
                  {HERO.visual.tag}
                </Box>
              </Box>

              <Box className="fl-sheet-summary">
                <Box>
                  <Box component="span" className="fl-summary-label">
                    План
                  </Box>
                  <Box component="span" className="fl-summary-value">
                    {formatMoney(HERO_SUMMARY.plan)}
                  </Box>
                </Box>
                <Box>
                  <Box component="span" className="fl-summary-label">
                    Факт
                  </Box>
                  <Box component="span" className="fl-summary-value fact">
                    {formatMoney(HERO_SUMMARY.fact)}
                  </Box>
                </Box>
                <Box className="fl-summary-progress">
                  <Box component="span" className="fl-summary-label">
                    Готово по деньгам
                  </Box>
                  <Box className="fl-progress-line">
                    <Box component="span" className="fl-summary-value">
                      {factPercent}%
                    </Box>
                    <Box component="small">{HERO_SUMMARY.positions} позиций</Box>
                  </Box>
                  <Box className="fl-bar" aria-hidden="true">
                    <Box component="span" style={{ width: `${factPercent}%` }} />
                  </Box>
                </Box>
              </Box>

              <Box className="fl-table" role="table" aria-label="Строки сметы: план и факт">
                <Box className="fl-row fl-row-head" role="row">
                  <Box component="span" role="columnheader">
                    Работа
                  </Box>
                  <Box component="span" role="columnheader">
                    План
                  </Box>
                  <Box component="span" role="columnheader">
                    Факт
                  </Box>
                  <Box component="span" role="columnheader">
                    Объём
                  </Box>
                </Box>

                {HERO_ROWS.map((row) => {
                  const percent = rowPercent(row);
                  return (
                    <Box className="fl-row" role="row" key={row.name}>
                      <Box className="fl-cell-name" role="rowheader">
                        <Box component="span">{row.name}</Box>
                        <Box component="span" className="fl-mobile-values">
                          {formatQuantity(row)}
                        </Box>
                      </Box>
                      <Box className="fl-cell-plan" role="cell">
                        {formatPlan(row)}
                      </Box>
                      <Box className="fl-cell-fact" role="cell">
                        {formatFact(row)}
                      </Box>
                      <Box
                        className={`fl-cell-progress${percent === 0 ? ' is-zero' : ''}`}
                        role="cell"
                      >
                        <Box component="span" className="fl-mini-bar" aria-hidden="true">
                          <Box component="span" style={{ width: `${percent}%` }} />
                        </Box>
                        {percent}%
                      </Box>
                    </Box>
                  );
                })}
              </Box>

              <Box className="fl-sheet-foot">
                <Box component="span">
                  <strong>
                    {HERO_SUMMARY.shownRows} из {HERO_SUMMARY.positions} позиций
                  </strong>{' '}
                  · показаны не все строки
                </Box>
                <Box component="span">{HERO.visual.footnoteRight}</Box>
              </Box>
            </Box>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
