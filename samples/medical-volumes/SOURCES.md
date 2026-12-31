# Medical volumes

The average head is the MNI ICBM152 2009 template (Copyright 1993-2009 Louis Collins, McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill University; free to use, copy, modify and distribute with this notice), taken from github.com/neurolabusc/niivue-images and made smaller. "Made for the test" means written from the format's description by a separate script, not by the reader here.

| File | What | From | Licence |
|---|---|---|---|
| ct-chest, mri-runs, mri-jpeg-ls, bones-12-bit-jpeg, colours-lossless-jpeg, deflated, ultrasound-clip, liver-region, radiation-dose, heart-trace, report, treatment-plan, outlines (.dcm) | DICOM in many packings and kinds | github.com/pydicom/pydicom, test files | MIT |
| x-ray-leg.dcm, mri-ten-slices.dcm | DICOM | github.com/pydicom/pydicom-data | MIT |
| head-jpeg2000.dcm | A slice of the average head, packed as JPEG 2000 | made for the test by a separate script, with OpenJPEG | as above |
| paper-inside.dcm | DICOM with a PDF inside | made for the test, written with pydicom | CC0 |
| disc/ | A disc index and its files | github.com/pydicom/pydicom, test files | MIT |
| head.nii.gz, head.mgz, x-head.hdr, x-head.img | Average head | written with nibabel | as above |
| head.nrrd, head.mha, head.gipl, brain.nhdr, brain.mhd and their data | Average head | written with ITK | as above |
| head.vff, head.hv, head.vmr, head.v16, head.inr.gz | Average head | made for the test | as above |
| bone.isq | Invented spongy bone | made for the test | CC0 |
| brain.mif.gz | Head with letters to tell left from right | github.com/niivue/niivue, test images | BSD-2-Clause |
| mri-version-2.nii, tiny.mnc, small.mnc, example4d+orig.*, tinypet.v | Small real scans | github.com/nipy/nibabel, test data | MIT, scans PDDL |
| x-phantom.PAR, x-phantom.REC | Philips scan of a phantom | psydata.ovgu.de/philips_achieva_testfiles, by way of nibabel | PDDL |
| TR_S_R.tt.gz, cortex.gii, lh-regions.mz3 | Fibres and surfaces | github.com/niivue/niivue, demo images | BSD-2-Clause |
| thalamus.tck, thalamus.trx | The fibres of TR_S_R, thinned out | written with nibabel, and by hand | BSD-2-Clause |
| tracks300.trk | Fornix fibres | github.com/dipy/dipy, data files | BSD-3-Clause |
| fibres.fib.gz | One map out of a DSI Studio file | github.com/niivue/niivue, demo images | BSD-2-Clause |
| lh.pial, lh.inflated, lh.curv, lh.bands.annot | Left half of the small niivue cortex; the bands are invented | written with nibabel | BSD-2-Clause |
| cortex.srf.gz | The same half as a BrainVoyager surface | made for the test | BSD-2-Clause |

Bigger and less clearly licensed files are in remote.json and only fetched for tests.

Names, folders and addresses of the people who saved these files were blanked in these copies.
