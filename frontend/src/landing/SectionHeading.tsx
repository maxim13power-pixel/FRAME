import { Box, Typography } from '@mui/material';

interface SectionHeadingProps {
  id: string;
  eyebrow: string;
  title: string;
  text?: string;
}

export default function SectionHeading({ id, eyebrow, title, text }: SectionHeadingProps) {
  return (
    <Box className="fl-section-head">
      <Typography className="fl-eyebrow">{eyebrow}</Typography>
      <Typography component="h2" id={id} className="fl-h2">
        {title}
      </Typography>
      {text ? <Typography className="fl-section-text">{text}</Typography> : null}
    </Box>
  );
}
