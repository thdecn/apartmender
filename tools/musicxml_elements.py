"""Construct elements for the reproducible piano score transcriptions."""
import xml.etree.ElementTree as ET


def child(parent, name, value=None, **attrs):
    node = ET.SubElement(parent, name, attrs)
    if value is not None:
        node.text = str(value)
    return node
