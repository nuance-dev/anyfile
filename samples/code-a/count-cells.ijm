// Counts the cells in every picture of a folder
input = getDirectory("Choose a folder");
files = getFileList(input);
setBatchMode(true);
run("Set Measurements...", "area mean centroid redirect=None decimal=2");

for (i = 0; i < files.length; i++) {
	if (!endsWith(files[i], ".tif")) continue;
	open(input + files[i]);
	run("8-bit");
	run("Subtract Background...", "rolling=50");
	setAutoThreshold("Otsu dark");
	run("Convert to Mask");
	run("Watershed");
	run("Analyze Particles...", "size=20-Infinity circularity=0.40-1.00 summarize");
	print(files[i] + ": " + nResults + " cells");
	close();
	showProgress(i + 1, files.length);
}

saveAs("Results", input + "cells.csv");
