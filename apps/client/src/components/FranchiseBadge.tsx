import type { FranchiseConfig } from '@auction-arena/shared';
import { getReadableTextColor, useFranchiseLogo } from '../branding/franchiseLogos';

interface FranchiseBadgeProps {
  config: Pick<FranchiseConfig, 'code' | 'name' | 'primaryColor' | 'secondaryColor'>;
  size?: number;
  rounded?: number;
}

/**
 * Displays an authorized local team logo when present in public/assets/logos/,
 * or cleanly falls back to a styled high-contrast team abbreviation badge.
 */
export function FranchiseBadge({ config, size = 26, rounded = 7 }: FranchiseBadgeProps) {
  const { url } = useFranchiseLogo(config.code);
  const textColor = getReadableTextColor(config.primaryColor);
  const fontSize = Math.max(8, Math.round(size * (config.code.length >= 4 ? 0.31 : 0.38)));

  return (
    <span
      title={config.name}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: `${rounded}px`,
        background: url
          ? 'radial-gradient(circle, #ffffff 62%, #e2e8f0 100%)'
          : config.primaryColor,
        border: `2px solid ${url ? config.primaryColor : config.secondaryColor}`,
        boxShadow: url ? `inset 0 0 0 1px ${config.secondaryColor}` : undefined,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        overflow: 'hidden',
        boxSizing: 'border-box',
        color: textColor,
        fontWeight: 900,
        fontSize: `${fontSize}px`,
        letterSpacing: '-0.02em',
        lineHeight: 1,
      }}
    >
      {url ? (
        <img
          src={url}
          alt={config.code}
          style={{ width: '86%', height: '86%', objectFit: 'contain' }}
        />
      ) : (
        config.code
      )}
    </span>
  );
}
