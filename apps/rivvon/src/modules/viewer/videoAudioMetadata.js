/** Read the finished file's audio tracks without decoding samples. */
export async function readVideoAudioTracks(blob) {
    let input;
    try {
        const { ALL_FORMATS, BlobSource, Input } = await import('mediabunny');
        input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
        const tracks = await input.getAudioTracks();
        return await Promise.all(tracks.map(async track => {
            const details = await Promise.allSettled([
                track.getCodec(), track.getSampleRate(), track.getNumberOfChannels(),
            ]);
            const [codec, sampleRate, channelCount] = details.map(result =>
                result.status === 'fulfilled' ? result.value : null);
            return { codec, sampleRate, channelCount };
        }));
    } catch {
        // An unreadable track table leaves audio unverified.
        return undefined;
    } finally {
        input?.dispose();
    }
}
