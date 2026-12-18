// frontend/src/pages/Landing.tsx
// Публичный лендинг. Секции и тексты — в frontend/src/landing/.
// Маршруты и приложение не затрагиваются: CTA ведут на /register, вход — на /login.
import { Box } from '@mui/material';
import '../landing/landing.css';
import { useLandingMeta } from '../landing/useLandingMeta';
import LandingHeader from '../landing/LandingHeader';
import HeroSection from '../landing/HeroSection';
import {
  AudienceSection,
  FaqSection,
  FinalCta,
  HowItWorks,
  PainSection,
  PricingSection,
  ScreensSection,
} from '../landing/LandingSections';
import LandingFooter from '../landing/LandingFooter';
import StickyCta from '../landing/StickyCta';

const Landing = () => {
  useLandingMeta();

  return (
    <Box className="fl-landing">
      <a className="fl-skip-link" href="#main">
        К содержанию
      </a>

      <LandingHeader />

      <Box component="main" id="main" tabIndex={-1}>
        <HeroSection />
        <PainSection />
        <HowItWorks />
        <ScreensSection />
        <AudienceSection />
        <PricingSection />
        <FaqSection />
        <FinalCta />
      </Box>

      <LandingFooter />
      <StickyCta />
    </Box>
  );
};

export default Landing;
