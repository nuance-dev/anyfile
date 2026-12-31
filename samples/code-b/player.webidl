[Exposed=Window]
interface AudioPlayer : EventTarget {
  constructor(USVString src, optional PlayerOptions options = {});

  readonly attribute double duration;
  attribute double currentTime;
  [SameObject] readonly attribute TrackList tracks;

  Promise<undefined> play();
  undefined pause();

  attribute EventHandler onended;
};

dictionary PlayerOptions {
  boolean loop = false;
  double volume = 1.0;
  Preload preload = "metadata";
};

enum Preload { "none", "metadata", "auto" };

interface TrackList {
  readonly attribute unsigned long length;
  getter Track (unsigned long index);
  iterable<Track>;
};

typedef (Track or DOMString) TrackLike;
