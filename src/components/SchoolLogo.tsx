import React, { useEffect, useRef, useState } from 'react';
import { GraduationCap } from 'lucide-react';

export const DEFAULT_SCHOOL_LOGO_URL =
  'https://res.cloudinary.com/h4bmtwx2/image/upload/v1795134316/Logo_AISYIYAH_BOARDING_SCHOOL_SMP_1.png';

interface SchoolLogoProps {
  src?: string | null;
  alt?: string;
  className?: string;
  iconClassName?: string;
  paddingClassName?: string;
}

export const SchoolLogo: React.FC<SchoolLogoProps> = ({
  src,
  alt = "SMP 'Aisyiyah Boarding School Malang",
  className = 'w-10 h-10 rounded-xl',
  iconClassName = 'w-5 h-5 text-white',
  paddingClassName = 'p-1',
}) => {
  const resolvedSrc = (src ?? '').trim() || DEFAULT_SCHOOL_LOGO_URL;
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [resolvedSrc]);

  if (hasError) {
    return (
      <div
        className={`${className} bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] flex items-center justify-center shadow-sm shrink-0`}
        aria-label={alt}
      >
        <GraduationCap className={iconClassName} />
      </div>
    );
  }

  return (
    <div
      className={`${className} relative overflow-hidden bg-white border border-pink-200/80 shadow-sm flex items-center justify-center shrink-0 ${paddingClassName}`}
    >
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-[#EC4899]/90 to-[#0EA5E9]/90 flex items-center justify-center"
        >
          <GraduationCap className={iconClassName} />
        </div>
      )}
      <img
        ref={imgRef}
        src={resolvedSrc}
        alt={alt}
        loading="eager"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setHasError(true)}
        className={`relative z-10 w-full h-full object-contain transition-opacity duration-300 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
};
