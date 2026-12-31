# Where these files come from

| File | From | Licence |
|---|---|---|
| eyes-closed.edf | physionet.org, EEG Motor Movement/Imagery Dataset 1.0.0, S001R02, first 10 seconds | ODC-BY 1.0 |
| sleep-stages.edf | physionet.org, Sleep-EDF Database Expanded 1.0.0, SC4001EC-Hypnogram | ODC-BY 1.0 |
| 208.hea, 208.dat, 208.atr | physionet.org, MIT-BIH Arrhythmia Database 1.0.0, record 208, first minute | ODC-BY 1.0 |
| twelve-leads.hea, twelve-leads.dat | physionet.org, PTB-XL 1.0.3, record 00001_hr, renamed | CC BY 4.0 |
| biosemi.bdf | github.com/mne-tools/mne-python, edf/tests/data/test.bdf, first 24 channels | BSD-3-Clause |
| test.vhdr, test.eeg, test.vmrk | github.com/mne-tools/mne-python, brainvision/tests/data, first 3 seconds | BSD-3-Clause |
| magnetic.fif | github.com/mne-tools/mne-python, io/tests/data/test_raw.fif, 61 channels, first 3 seconds | BSD-3-Clause |
| sensor-net.raw | github.com/mne-tools/mne-python, egi/tests/data/test_egi.raw | BSD-3-Clause |
| annotated-ecg.xml | github.com/FDA/aecg-python, ectd_example, subject1_0.xml | CC0 |
| firing.abf | github.com/swharden/pyABF, data/abfs/File_axon_5.abf | MIT |
| physiology.acq | github.com/uwmadison-chm/bioread, physio-3.8.1.acq, first 10 seconds | MIT |
| minimal.xdf | github.com/xdf-modules/example-files | MIT |
| simple-probe.snirf | github.com/fNIRS/snirf-samples, basic/Simple_Probe.snirf | public domain |

Made for the test, by separate scripts from what is known of each format, CC0 unless told otherwise:

- steps-360.ecg: original synthetic steps in two interleaved leads, 13 frames at 360 Hz, 5000 and 2500 nV per count ([ISHNE format](https://www.amps-llc.com/uploads/2017-12-7/The_ISHNE_Format.pdf)).
- two-rates.edf: original synthetic steps in two half-second records, 8 Hz with a nonzero offset and 4 Hz with negative gain ([EDF format](https://www.edfplus.info/specs/edf.html)). Run `node --test scripts/check-waveforms.mjs` for the expected samples of both files and an in-memory [EDF+D](https://www.edfplus.info/specs/edfplus.html) variant.
- resting.scp, resting-muse.xml, holter.ecg: the curves of twelve-leads.dat (PTB-XL, CC BY 4.0) in other formats
- motor-imagery.gdf, eyes-closed.set, eyes-closed.cnt, eyes-closed.trc, task.xdf: the curves of eyes-closed.edf (ODC-BY 1.0) in other formats
- hippocampus.rhd, stimulation.rhs, array.ns5, raster.nev, tetrode.ncs, single-cell.nse, 100_CH1.continuous, tetrode.spikes, maze-run.plx, theta-cells.nex5, dish.raw: invented cells
- current-steps.atf, current-steps.wcp, current-steps.dat, single-channel.edr, breathing.smr: an invented cell on the bench
- coast-ride.hrm: an invented bicycle ride

No real file was at hand to check the readers of these against: scp, muse xml, ishne, gdf, eeglab set, neuroscan cnt, intan, blackrock, atf, polar hrm. The others were checked on the real recordings in remote.json.

Fetched by `scripts/fetch.mjs`: see remote.json. Those stay outside because of their size or a share-alike licence.

Names, folders and addresses of the people who saved these files were blanked in these copies.
