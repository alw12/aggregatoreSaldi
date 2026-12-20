import Link from "next/link";
import { fullName, initials } from "@/lib/profile";
import { getProfile } from "@/lib/profile-store";

/** In testata: la foto del profilo (o le iniziali) che porta alla pagina Profilo. */
export async function ProfileAvatar() {
  const p = await getProfile();
  const name = fullName(p);
  return (
    <Link className="btn btn-quiet icon-btn avatar-btn" href="/profilo" title={name ? `Profilo di ${name}` : "Profilo"}>
      <span className="avatar" aria-hidden>
        {p?.photoAt ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- foto privata, già piccola: niente ottimizzatore di immagini */}
            <img src={`/api/profile/photo?v=${encodeURIComponent(p.photoAt)}`} alt="" width={32} height={32} />
          </>
        ) : (
          initials(p) || <Person />
        )}
      </span>
      <span className="sr-only">Profilo</span>
    </Link>
  );
}

function Person() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" />
    </svg>
  );
}

ProfileAvatar.Fallback = function Fallback() {
  return (
    <span className="btn btn-quiet icon-btn avatar-btn" aria-hidden>
      <span className="avatar"><Person /></span>
    </span>
  );
};
