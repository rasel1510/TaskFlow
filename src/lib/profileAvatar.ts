interface ProfileIdentity {
  name?: string | null;
  email?: string | null;
  avatar?: string | null;
}

function avatarImageSource(value?: string | null) {
  const source = value?.trim();
  // Older Google sign-ups stored this placeholder when Google supplied no photo.
  if (source?.startsWith('https://api.dicebear.com/7.x/avataaars/svg?seed=')) return undefined;
  return source && /^(https?:\/\/|\/(?!\/)|data:image\/)/i.test(source) ? source : undefined;
}

function firstTwoLetters(value?: string | null) {
  return value?.toUpperCase().match(/\p{L}\p{M}*/gu)?.slice(0, 2).join('') ?? '';
}

export function getProfileAvatar(
  profile?: ProfileIdentity | null,
  sessionUser?: (ProfileIdentity & { image?: string | null }) | null,
) {
  const name = profile?.name?.trim() || sessionUser?.name?.trim() || '';
  const email = profile?.email?.trim() || sessionUser?.email;

  return {
    name,
    photo: avatarImageSource(profile?.avatar ?? sessionUser?.avatar) ?? avatarImageSource(sessionUser?.image),
    initials: firstTwoLetters(name) || firstTwoLetters(email) || '?',
  };
}
