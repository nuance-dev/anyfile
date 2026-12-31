package org.example.music;

import org.example.music.Track;

/** What other apps may ask of the player. */
interface IMusicPlayer {
    void play(in Track track);
    void pause();
    boolean isPlaying();
    int getPosition();
    List<Track> getQueue();
    oneway void setVolume(float level);
}
