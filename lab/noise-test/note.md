# Noise test

Generated from `results.json`. One prompt ran against itself 10 times on 10 cases, starting on 2026-12-24.

## Verdict

**Scores vary: with 3 runs per case, "fail on a 5-point drop" flags 36.7% of comparisons between the prompt and itself.** The rule, fixed before the first real run: 10% or more means scores vary, 5% or less means they barely vary, and anything between is borderline.

| Runs per case | Comparisons | Fail on any drop | Fail on a 5-point drop | Largest drop |
| --- | --- | --- | --- | --- |
| 1 | 90 | 41.1% | 41.1% | 50.0 points |
| 3 | 4200 | 45.5% | 36.7% | 36.7 points |

Every flag is a false alarm, because the prompt never changed. The comparisons reuse the same runs, so they are not independent, and these rates are estimates for these cases only. Drops and gains are equally likely here, so no rate can pass 50%.

## Spread between runs

- Pass rate per run: 60%, 60%, 30%, 60%, 30%, 60%, 40%, 50%, 50%, 10%
- Lowest 10%, highest 60%, average 45%
- "Does the message say what changed?" got a yes for 83 of 100 answers
- "Does the message explain why the change was made?" got a yes for 58 of 100 answers
- "Is every claim in the message supported by the change?" got a yes for 76 of 100 answers

## Cases

9 of 10 cases flipped: the same prompt passed in some runs and failed in others.

| Case | Passed | Flipped | Different messages | Runs in order |
| --- | --- | --- | --- | --- |
| `8820d5d` | 4 of 10 | yes | 10 | ✓ ✗ ✗ ✓ ✗ ✗ ✗ ✓ ✓ ✗ |
| `2cf04f9` | 4 of 10 | yes | 10 | ✗ ✗ ✗ ✗ ✓ ✓ ✓ ✗ ✗ ✓ |
| `8cab5ce` | 2 of 10 | yes | 10 | ✓ ✓ ✗ ✗ ✗ ✗ ✗ ✗ ✗ ✗ |
| `96492f3` | 8 of 10 | yes | 10 | ✓ ✓ ✓ ✓ ✗ ✓ ✓ ✓ ✓ ✗ |
| `9e07ff5` | 8 of 10 | yes | 10 | ✓ ✓ ✓ ✓ ✗ ✓ ✓ ✓ ✓ ✗ |
| `92799aa` | 6 of 10 | yes | 9 | ✓ ✓ ✗ ✗ ✓ ✓ ✓ ✓ ✗ ✗ |
| `f2c6406` | 4 of 10 | yes | 10 | ✗ ✗ ✓ ✓ ✓ ✗ ✗ ✗ ✓ ✗ |
| `9740d06` | 0 of 10 | no | 9 | ✗ ✗ ✗ ✗ ✗ ✗ ✗ ✗ ✗ ✗ |
| `99c62a6` | 4 of 10 | yes | 10 | ✓ ✓ ✗ ✓ ✗ ✓ ✗ ✗ ✗ ✗ |
| `0575918` | 5 of 10 | yes | 10 | ✗ ✓ ✗ ✓ ✗ ✓ ✗ ✓ ✓ ✗ |

## Cost

- Per message written: 0.85 Neurons, for 307 tokens in and 37 out on average
- Per message graded: 16.57 Neurons, for 449 tokens in and 308 out on average
- In total: 1741.85 Neurons, including 0 failed calls

## A pass and a fail from each case that flipped

### `8820d5d`

Passed in run 1:

```text
Changed magic number comparison to use bytes literal for better compatibility. Updated file opening mode in test cases to "rb" for reading in binary mode.
```

Failed in run 2 (the grader said no, no, no):

```text
Change: Updated the file opening mode in read_roi function and test cases from 'r' to 'rb' to correctly handle binary files.

Reason: The file read operation is dealing with binary data ('Iout' magic number), hence the file mode should be changed to 'rb' to open the file in binary read mode. This ensures that the data is read correctly without any unexpected interpretation.
```

### `2cf04f9`

Passed in run 5:

```text
Refactor DynamicConfigurationAwareConfig class for code clarity and modularity.
```

Failed in run 1 (the grader said no, yes, no):

```text
Refactor the method to be static and remove unnecessary parameters. This change improves code readability and adheres to best practices.
```

### `8cab5ce`

Passed in run 1:

```text
Update setup.py to include 'sdist' command for building source distribution before uploading to PyPI. This allows distribution of source files along with wheel files.
```

Failed in run 3 (the grader said yes, yes, no):

```text
Add sdist command to the BuildAndUploadCommand for better packaging and distribution
```

### `96492f3`

Passed in run 1:

```text
Commit Message: "Update endpoint URL to use HTTPS protocol for Azure Storage DFS"

Changes:
- Modified the endpoint URL in the AppendFlushExample.java sample code to use HTTPS protocol instead of HTTP for Azure Storage DFS service. This ensures secure communication between the application and the Azure Storage service.

Reason:
HTTPS is a more secure protocol compared to HTTP, as it encrypts the data in transit, protecting it from potential eavesdropping or tampering. Using HTTPS is a best practice for transmitting sensitive data over the network, especially when dealing with cloud services like Azure Storage. This change enhances the security of the sample code and aligns with industry standards for secure data transmission.
```

Failed in run 5 (the grader said yes, no, yes):

```text
Commit Message: Update endpoint URL to use HTTPS protocol for Azure Data Lake Storage Gen2 samples.
```

### `9e07ff5`

Passed in run 1:

```text
Commit Message: "Add setFormatter method to MultiProcessingHandler for consistent logging formatting"

Reason: The change involves adding a `setFormatter` method to the `MultiProcessingHandler` class. This method allows for consistent formatting of log messages across the handler and its sub-handler, ensuring that all logged messages adhere to a standard format. This change improves the maintainability and readability of the logging output.
```

Failed in run 5 (the grader said yes, no, yes):

```text
"Add setFormatter method to MultiProcessingHandler to propagate formatter to sub_handler"
```

### `92799aa`

Passed in run 1:

```text
Add '--special' option to include special cards in search results
```

Failed in run 3 (the grader said yes, no, yes):

```text
feat: Add --special option to include special cards (e.g. planes) in search results
```

### `f2c6406`

Passed in run 3:

```text
Refactor replaceAll method to include double backslashes for Android compatibility
```

Failed in run 1 (the grader said no, yes, yes):

```text
Fixed regex issue for Android compatibility in AbstractRequest.java.
```

### `99c62a6`

Passed in run 1:

```text
"Add wagtailmedia and wagtail.contrib.settings to INSTALLED_APPS for enhanced media handling and settings management"
```

Failed in run 3 (the grader said yes, no, yes):

```text
"Add wagtailmedia and wagtail.contrib.settings apps"
```

### `0575918`

Passed in run 2:

```text
Change: Added platform-specific check for the assertion of aggregated losses with taxonomy.

Reason: The existing code was not compatible with the 'darwin' platform, causing potential failures in tests running on macOS. This modification ensures that the assertion only runs when the platform is not 'darwin', thereby maintaining the integrity of the tests across different operating systems.
```

Failed in run 1 (the grader said yes, no, yes):

```text
Refactor scenario_risk_test.py to include platform-specific conditional testing
```
