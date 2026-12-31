#!/usr/bin/env groovy
@Grab('com.drewnoakes:metadata-extractor:2.19.0')
import com.drew.imaging.ImageMetadataReader
import com.drew.metadata.exif.ExifSubIFDDirectory
import java.nio.file.Files

// Puts photos into folders by year and month.
def (source, target) = args.collect { new File(it) }
def moved = 0

source.eachFileRecurse { file ->
    if (!(file.name ==~ /(?i).*\.jpe?g/)) return

    def date = ImageMetadataReader.readMetadata(file)
        .getFirstDirectoryOfType(ExifSubIFDDirectory)
        ?.dateOriginal ?: new Date(file.lastModified())

    def folder = new File(target, date.format('yyyy/MM'))
    folder.mkdirs()
    Files.move(file.toPath(), folder.toPath().resolve(file.name))
    moved++
}

println moved ? "Moved $moved photos." : 'Nothing to do.'
