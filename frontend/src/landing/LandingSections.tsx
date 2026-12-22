import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  Typography,
} from '@mui/material';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { Link as RouterLink } from 'react-router-dom';
import SectionHeading from './SectionHeading';
import Shot from './Shot';
import {
  AUDIENCE,
  CTA_LABEL,
  FAQ,
  FACTS,
  FINAL_CTA,
  HOW,
  LOGIN_LABEL,
  LOGIN_URL,
  PAIN,
  PRICING,
  REGISTER_URL,
  SCREENS,
  formatMoney,
  formatPlanLimits,
} from './content';
import { useLandingPlans } from './useLandingPlans';

export function PainSection() {
  return (
    <Box component="section" className="fl-section" aria-labelledby="fl-pain-title">
      <Box className="fl-container">
        <SectionHeading id="fl-pain-title" eyebrow={PAIN.eyebrow} title={PAIN.title} text={PAIN.text} />
        <Box className="fl-pain-grid">
          {PAIN.items.map((item) => (
            <Box className="fl-pain-item" key={item.number}>
              <Box component="span" className="fl-pain-number">
                {item.number}
              </Box>
              <Typography component="h3" className="fl-h3">
                {item.title}
              </Typography>
              <Typography className="fl-body">{item.text}</Typography>
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}

export function HowItWorks() {
  return (
    <Box
      component="section"
      id="how"
      className="fl-section fl-section--alt"
      aria-labelledby="fl-how-title"
    >
      <Box className="fl-container">
        <SectionHeading id="fl-how-title" eyebrow={HOW.eyebrow} title={HOW.title} text={HOW.text} />
        <Box className="fl-steps">
          {HOW.steps.map((step) => (
            <Box className="fl-step" key={step.number}>
              <Box component="span" className="fl-step-number">
                {step.number}
              </Box>
              <Typography component="h3" className="fl-h3">
                {step.title}
              </Typography>
              <Typography className="fl-body">{step.text}</Typography>
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}

export function ScreensSection() {
  const [wideShot, phoneShot] = SCREENS.shots;

  return (
    <Box
      component="section"
      id="screens"
      className="fl-section"
      aria-labelledby="fl-screens-title"
    >
      <Box className="fl-container">
        <SectionHeading
          id="fl-screens-title"
          eyebrow={SCREENS.eyebrow}
          title={SCREENS.title}
          text={SCREENS.text}
        />
        <Box className="fl-screens-grid">
          <Shot key={phoneShot.id} shot={phoneShot} />
          <Box className="fl-screens-main">
            <Shot key={wideShot.id} shot={wideShot} />
            <Box component="dl" className="fl-facts">
              {FACTS.map((fact) => (
                <Box className="fl-fact" key={fact.label}>
                  <Typography component="dt">{fact.label}</Typography>
                  <Typography component="dd">{fact.text}</Typography>
                </Box>
              ))}
            </Box>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

export function AudienceSection() {
  return (
    <Box
      component="section"
      id="audience"
      className="fl-section fl-section--tint"
      aria-labelledby="fl-audience-title"
    >
      <Box className="fl-container">
        <SectionHeading
          id="fl-audience-title"
          eyebrow={AUDIENCE.eyebrow}
          title={AUDIENCE.title}
          text={AUDIENCE.text}
        />
        <Box className="fl-audience-grid">
          {AUDIENCE.items.map((item) => (
            <Box className="fl-audience-item" key={item.title}>
              <Typography component="h3" className="fl-h3">
                {item.title}
              </Typography>
              <Typography className="fl-body">{item.text}</Typography>
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}

export function PricingSection() {
  const { plans, loading, error } = useLandingPlans();

  return (
    <Box
      component="section"
      id="pricing"
      className="fl-section"
      aria-labelledby="fl-pricing-title"
    >
      <Box className="fl-container">
        <SectionHeading
          id="fl-pricing-title"
          eyebrow={PRICING.eyebrow}
          title={PRICING.title}
          text={PRICING.text}
        />
        {loading && (
          <Typography className="fl-pricing-note" role="status">
            {PRICING.loading}
          </Typography>
        )}
        {error && (
          <Typography className="fl-pricing-note" role="alert">
            {PRICING.error}
          </Typography>
        )}
        {!loading && !error && (
          <Box className="fl-plans">
            {plans.map((plan) => (
              <Box component="article" className="fl-plan" key={plan.code}>
                <Typography component="h3" className="fl-plan-name">
                  {plan.name}
                </Typography>
                <Box className="fl-plan-price-row">
                  <Box component="span" className="fl-plan-price">
                    {formatMoney(plan.priceMonthly)}
                  </Box>
                  <Box component="span" className="fl-plan-period">
                    {PRICING.period}
                  </Box>
                </Box>
                <Typography className="fl-plan-description">
                  {PRICING.descriptions[plan.code] ?? ''}
                </Typography>
                <Box component="ul" className="fl-plan-limits">
                  {formatPlanLimits(plan).map((limit) => (
                    <Box component="li" key={limit}>
                      <CheckRoundedIcon aria-hidden="true" />
                      <span>{limit}</span>
                    </Box>
                  ))}
                </Box>
              </Box>
            ))}
          </Box>
        )}
        <Typography className="fl-pricing-note">{PRICING.included}</Typography>
        <Box className="fl-pricing-cta">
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
          <Typography className="fl-pricing-cta-note">
            Бесплатный «Старт» доступен после регистрации.
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}

export function FaqSection() {
  return (
    <Box
      component="section"
      id="faq"
      className="fl-section fl-section--alt"
      aria-labelledby="fl-faq-title"
    >
      <Box className="fl-container">
        <SectionHeading id="fl-faq-title" eyebrow={FAQ.eyebrow} title={FAQ.title} />
        <Box className="fl-faq">
          {FAQ.items.map((item, index) => (
            <Accordion
              key={item.question}
              id={`fl-faq-accordion-${index}`}
              className="fl-accordion"
              disableGutters
              elevation={0}
              defaultExpanded={index === 0}
            >
              <AccordionSummary
                id={`fl-faq-header-${index}`}
                aria-controls={`fl-faq-panel-${index}`}
                expandIcon={<ExpandMoreRoundedIcon />}
              >
                <Typography component="span" className="fl-faq-question">
                  {item.question}
                </Typography>
              </AccordionSummary>
              <AccordionDetails id={`fl-faq-panel-${index}`}>
                <Typography className="fl-faq-answer">{item.answer}</Typography>
              </AccordionDetails>
            </Accordion>
          ))}
        </Box>
      </Box>
    </Box>
  );
}

export function FinalCta() {
  return (
    <Box component="section" className="fl-final" aria-labelledby="fl-final-title">
      <Box className="fl-container">
        <Box className="fl-final-inner">
          <Box>
            <Typography className="fl-eyebrow">{FINAL_CTA.eyebrow}</Typography>
            <Typography component="h2" id="fl-final-title" className="fl-final-title">
              {FINAL_CTA.title}
            </Typography>
            <Typography className="fl-final-text">{FINAL_CTA.text}</Typography>
          </Box>
          <Box>
            <Box className="fl-final-actions">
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
                component={RouterLink}
                to={LOGIN_URL}
                variant="outlined"
                className="fl-btn fl-btn-lg fl-btn-ghost-light"
              >
                {LOGIN_LABEL}
              </Button>
            </Box>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
