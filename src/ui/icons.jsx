export function Icon({ name, size = 18 }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  };
  switch (name) {
    case 'select':
      return (
        <svg {...common}><path d="M5 3l6.5 17 2.2-6.5L20 11z" /></svg>
      );
    case 'sphere':
      return (
        <svg {...common}><circle cx="12" cy="12" r="8" /><path d="M4.5 10c3 2 12 2 15 0" opacity=".45" /></svg>
      );
    case 'box':
      return (
        <svg {...common}><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M4 7.5l8 4.5 8-4.5M12 12v9" opacity=".55" /></svg>
      );
    case 'triangle':
      return (
        <svg {...common}><path d="M12 4l8 14H4z" /><path d="M12 8l4.8 8.4M12 8L7.2 16.4M8 18l-2-3.5M16 18l2-3.5" opacity=".5" /></svg>
      );
    case 'capsule':
      return (
        <svg {...common}><rect x="7" y="2.5" width="10" height="19" rx="5" /><path d="M7 12h10" opacity=".45" /></svg>
      );
    case 'cylinder':
      return (
        <svg {...common}><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" /></svg>
      );
    case 'static':
      return (
        <svg {...common}><rect x="4" y="13" width="16" height="7" rx="1" /><path d="M12 13V4M8 8l4-4 4 4" opacity=".6" /></svg>
      );
    case 'joint':
      return (
        <svg {...common}><circle cx="7" cy="7" r="3" /><circle cx="17" cy="17" r="3" /><path d="M9.5 9.5l5 5" /></svg>
      );
    case 'force':
      return (
        <svg {...common}><path d="M13 2L5 13h6l-1 9 9-12h-6z" /></svg>
      );
    case 'trash':
      return (
        <svg {...common}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>
      );
    case 'play':
      return (
        <svg {...common} fill="currentColor" stroke="none"><path d="M7 4.5l12 7.5-12 7.5z" /></svg>
      );
    case 'pause':
      return (
        <svg {...common} fill="currentColor" stroke="none"><rect x="6" y="4.5" width="4" height="15" rx="1" /><rect x="14" y="4.5" width="4" height="15" rx="1" /></svg>
      );
    case 'step':
      return (
        <svg {...common}><path d="M6 5l9 7-9 7z" fill="currentColor" stroke="none" /><path d="M18 4v16" /></svg>
      );
    case 'record':
      return (
        <svg {...common}><circle cx="12" cy="12" r="7" fill="currentColor" stroke="none" /></svg>
      );
    case 'replay':
      return (
        <svg {...common}><path d="M4 12a8 8 0 1 0 3-6.2" /><path d="M4 4v5h5" /></svg>
      );
    case 'download':
      return (
        <svg {...common}><path d="M12 3v12M7 10l5 5 5-5M4 20h16" /></svg>
      );
    case 'upload':
      return (
        <svg {...common}><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>
      );
    case 'chevron':
      return <svg {...common}><path d="M9 5l7 7-7 7" /></svg>;
    case 'sun':
      return (
        <svg {...common}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19" /></svg>
      );
    case 'moon':
      return <svg {...common}><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" /></svg>;
    case 'camera':
      return (
        <svg {...common}><path d="M4 7h3l2-3h6l2 3h3v12H4z" /><circle cx="12" cy="13" r="3.4" /></svg>
      );
    case 'grid':
      return (
        <svg {...common}><path d="M4 4h16v16H4zM4 12h16M12 4v16" /></svg>
      );
    case 'wake':
      return (
        <svg {...common}><circle cx="12" cy="12" r="4" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /></svg>
      );
    default:
      return null;
  }
}
