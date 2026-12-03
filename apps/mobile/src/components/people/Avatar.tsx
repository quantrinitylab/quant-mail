/**
 * Initials avatar with an optional contact photo (fetched with the session token).
 */

import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { avatarColor, initialsFor, rn } from '../../lib/mail-utils';
import { AuthedImageSource, contactPhotoSource } from '../../lib/api-people';

export function Avatar(props: {
  name: string;
  seed?: string;
  size?: number;
  contactId?: string;
  hasPhoto?: boolean;
  /** Changes when the photo changes so the image is refetched. */
  version?: string;
  initials?: string;
}): React.ReactElement {
  const size = props.size ?? 40;
  const [source, setSource] = useState<AuthedImageSource | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    if (props.contactId && props.hasPhoto) {
      contactPhotoSource(props.contactId, props.version)
        .then((s) => {
          if (alive) setSource(s);
        })
        .catch(() => undefined);
    } else {
      setSource(null);
    }
    return () => {
      alive = false;
    };
  }, [props.contactId, props.hasPhoto, props.version]);

  const Image = rn.Image;
  if (source && !failed) {
    return (
      <Image
        source={source}
        onError={() => setFailed(true)}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        accessibilityLabel={props.name}
      />
    );
  }
  const label = props.initials || initialsFor(props.name || props.seed || '?');
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: avatarColor(props.seed || props.name || '?'),
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: '#FFFFFF', fontSize: Math.round(size * 0.38), fontWeight: '600' }}>{label}</Text>
    </View>
  );
}
