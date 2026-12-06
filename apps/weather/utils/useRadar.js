import { useEffect, useState } from 'react';
import { loadRadar, radarSupported } from './radarSource';

// Loads radar and the nowcast for a place. `refreshKey` reloads it (the
// forecast's own timestamp, so the refresh button refreshes both).
const useRadar = (lat, lon, { enabled = true, refreshKey, noun } = {}) => {
  const supported = enabled && lat != null && lon != null && radarSupported(lat, lon);
  const [state, setState] = useState({ status: 'idle' });

  useEffect(() => {
    if (!supported) {
      setState({ status: 'idle' });
      return undefined;
    }
    let live = true;
    setState((s) => ({ ...s, status: 'loading' }));
    loadRadar(lat, lon, { noun })
      .then((data) => live && setState({ status: 'ready', data }))
      .catch((err) => {
        console.warn('Radar failed', err?.message);
        if (live) setState({ status: 'error' });
      });
    return () => {
      live = false;
    };
  }, [supported, lat, lon, refreshKey, noun]);

  return { supported, ...state };
};

export default useRadar;
